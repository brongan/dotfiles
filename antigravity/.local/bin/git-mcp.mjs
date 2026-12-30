#!/usr/bin/env node
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import {
	link,
	lstat,
	mkdir,
	mkdtemp,
	open,
	readdir,
	realpath,
	rename,
	rm,
	rmdir,
	unlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/**
 * @typedef {{ key: string, name: string, email: string }} Signing
 * @typedef {{ fetchHosts: Set<string>, pushPrefixes: string[], jjConfig: Buffer | null }} Policy
 * @typedef {{ name: string, fetchUrls: string[], pushUrls: string[] }} Remote
 * @typedef {{ name: string, url: string }} Target
 * @typedef {{ root: string, gitDir: string }} RepoLocation
 * @typedef {RepoLocation & { hasJj: boolean }} Repo
 * @typedef {Map<string, string | null>} Refs Full ref name to OID, or null for a symref or malformed ref.
 */

const MAX_FILE_BYTES = 1024 * 1024;
const MAX_PACKED_REFS_BYTES = 64 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const MAX_ERROR_CHARS = 4000;
const MAX_REPORTED_REFS = 50;
const MAX_TREE_DEPTH = 64;
const MAX_SIGNED_COMMITS = 50;
const NETWORK_TIMEOUT_MS = 120_000;
const LOCAL_TIMEOUT_MS = 60_000;
const ROOTS_TIMEOUT_MS = 10_000;

const READ_UNTRUSTED = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const CREATE_EXCLUSIVE = constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW;

const OID = /^[0-9a-f]{40}$/;
const ZERO_OID = "0".repeat(40);
const PROTECTED_BRANCHES = new Set(["main", "master", "trunk"]);

// Parsing and validation

const HOST = "[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?";
const USER = "[A-Za-z0-9_][A-Za-z0-9._-]*";
const PORT = "[1-9][0-9]{0,4}";
const HTTPS_URL = new RegExp(`^https://(?<host>${HOST})(?::443)?/(?<path>[^\\s\\\\?#]*)$`);
const SSH_URL = new RegExp(
	`^ssh://(?:(?<user>${USER})@)?(?<host>${HOST})(?::(?<port>${PORT}))?/(?<path>[^\\s\\\\?#]*)$`,
);
const SCP_URL = new RegExp(`^(?<user>${USER})@(?<host>${HOST}):(?<path>[^\\s\\\\?#]+)$`);
const ALLOWED_HOST = new RegExp(`^(?<host>${HOST})(?::(?<port>${PORT}))?$`);

/** Returns the lowercase `host[:non-default-port]` of a supported URL, or null. */
export function remoteUrlHost(url) {
	if (/[\x00-\x1f\x7f-\x9f]/.test(url)) return null;
	const match = HTTPS_URL.exec(url) ?? SSH_URL.exec(url) ?? (/::|:\/\//.test(url) ? null : SCP_URL.exec(url));
	if (match === null) return null;
	const { host, port } = match.groups;
	if (port === undefined || port === "22") return host.toLowerCase();
	return Number(port) <= 65535 ? `${host.toLowerCase()}:${port}` : null;
}

export function parseAllowedHost(value) {
	const match = ALLOWED_HOST.exec(value);
	const port = match?.groups.port;
	if (match === null || port === "22" || Number(port ?? 0) > 65535) {
		throw new Error(
			`--allow-fetch-host must be a host with an optional non-default SSH port: ${JSON.stringify(value)}`,
		);
	}
	return value.toLowerCase();
}

export function parsePushPrefix(value) {
	if (!value.endsWith("/") || remoteUrlHost(`${value}repo`) === null) {
		throw new Error(`--allow-push must be a supported URL prefix that ends with "/": ${JSON.stringify(value)}`);
	}
	return value;
}

export function isValidRemoteName(name) {
	return /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(name) && !name.includes("..") && !name.endsWith(".lock");
}

/** Applies the rules of git-check-ref-format, and rejects names that are not UTF-8. */
export function isValidRefName(ref) {
	return ref !== "@" && !/[\x00-\x20\x7f~^:?*[\\\ufffd]|\.\.|@\{|\.$/.test(ref)
		&& ref.split("/").every((part) => part !== "" && !part.startsWith(".") && !part.endsWith(".lock"));
}

export function isValidBranch(branch) {
	return branch !== "HEAD" && !branch.startsWith("-") && isValidRefName(`refs/heads/${branch}`);
}

const isOid = (value) => OID.test(value) && value !== ZERO_OID;

const ARGUMENTS = {
	cwd: { type: "string", valid: isAbsolute, rule: "must be an absolute path" },
	remote: { type: "string", valid: isValidRemoteName, rule: "is not a valid remote name" },
	branch: { type: "string", valid: isValidBranch, rule: "is not a valid branch name" },
	commit: { type: "string", valid: isOid, rule: "must be a full 40-character lowercase commit ID" },
	allRemotes: { type: "boolean", valid: () => true, rule: "" },
	forceWithLease: { type: "boolean", valid: () => true, rule: "" },
};

function parseArguments(raw, allowed, required) {
	if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error("arguments must be an object");
	// Antigravity adds the display-only toolSummary field to every call.
	const { toolSummary: _, ...args } = raw;
	for (const [name, value] of Object.entries(args)) {
		if (!allowed.includes(name)) throw new Error(`unknown argument: ${name}`);
		const { type, valid, rule } = ARGUMENTS[name];
		if (typeof value !== type) throw new Error(`${name} must be a ${type}`);
		if (!valid(value)) throw new Error(`${name} ${rule}: ${JSON.stringify(value)}`);
	}
	for (const name of required) {
		if (!Object.hasOwn(args, name)) throw new Error(`missing argument: ${name}`);
	}
	return args;
}

export function parseFetchArguments(raw) {
	return parseArguments(raw, ["cwd", "remote", "branch"], ["cwd"]);
}

export function parsePushArguments(raw) {
	const allowed = ["cwd", "branch", "commit", "remote", "allRemotes", "forceWithLease"];
	const { allRemotes = false, forceWithLease = false, ...args } = parseArguments(raw, allowed, ["cwd", "branch"]);
	if (args.remote !== undefined && allRemotes) throw new Error("remote and allRemotes are mutually exclusive");
	if (forceWithLease && PROTECTED_BRANCHES.has(args.branch)) {
		throw new Error(`forceWithLease is not allowed on ${args.branch}`);
	}
	return { ...args, allRemotes, forceWithLease };
}

export function parseCli(argv) {
	const repeatable = { type: "string", multiple: true, default: [] };
	const { values } = parseArgs({
		args: argv,
		strict: true,
		allowPositionals: false,
		options: {
			"allow-fetch-host": repeatable,
			"allow-push": repeatable,
		},
	});
	const splitList = (items) => items.flatMap((value) => value.split(","));
	return {
		fetchHosts: new Set(splitList(values["allow-fetch-host"]).map(parseAllowedHost)),
		pushPrefixes: splitList(values["allow-push"]).map(parsePushPrefix),
	};
}

/** Returns the URIs in a `roots/list` result. */
export function parseRoots(result) {
	const roots = result?.roots;
	if (!Array.isArray(roots) || !roots.every((root) => typeof root?.uri === "string")) {
		throw new Error("roots/list returned an invalid result");
	}
	return roots.map(({ uri }) => uri);
}

/** Parses `git config --list --null` output. Fails on settings that would redirect or reinterpret the repository. */
export function parseRemotes(output) {
	/** @type {Map<string, { url: string[], pushurl: string[] }>} */
	const remotes = new Map();
	for (const entry of output.split("\0").slice(0, -1)) {
		const newline = entry.indexOf("\n");
		const key = newline === -1 ? entry : entry.slice(0, newline);
		const value = newline === -1 ? null : entry.slice(newline + 1);
		if (/^include(if)?\./.test(key) || key === "extensions.worktreeconfig") {
			throw new Error(`unsupported Git config: ${key}`);
		}
		if (key === "extensions.objectformat" && value !== "sha1") throw new Error("only SHA-1 repositories are supported");
		if (key === "extensions.refstorage" && value !== "files") {
			throw new Error("only the files ref storage is supported");
		}

		const [firstDot, lastDot] = [key.indexOf("."), key.lastIndexOf(".")];
		if (!key.startsWith("remote.") || firstDot === lastDot) continue;
		const [name, setting] = [key.slice(firstDot + 1, lastDot), key.slice(lastDot + 1)];
		if (!isValidRemoteName(name)) throw new Error(`invalid remote name in Git config: ${JSON.stringify(name)}`);
		const urls = remotes.get(name) ?? { url: [], pushurl: [] };
		remotes.set(name, urls);
		if (setting !== "url" && setting !== "pushurl") continue;
		if (!value) throw new Error(`remote ${name} has an empty ${setting}`);
		urls[setting].push(value);
	}
	return [...remotes].map(([name, { url, pushurl }]) => ({
		name,
		fetchUrls: url,
		pushUrls: pushurl.length > 0 ? pushurl : url,
	}));
}

function fetchDenial({ fetchUrls }, fetchHosts) {
	if (fetchUrls.length !== 1) return `has ${fetchUrls.length} fetch URLs, expected 1`;
	const host = remoteUrlHost(fetchUrls[0]);
	if (host === null) return "has an unsupported fetch URL";
	return fetchHosts.has(host) ? null : `fetches from ${host}, which is not allowed`;
}

export function isAllowedPushUrl(url, pushPrefixes) {
	if (remoteUrlHost(url) === null) return false;
	return pushPrefixes.some((prefix) => {
		if (!url.startsWith(prefix)) return false;
		const repo = url.slice(prefix.length);
		return /^[A-Za-z0-9._-]+$/.test(repo) && repo !== "." && repo !== "..";
	});
}

function pushDenial({ pushUrls }, pushPrefixes) {
	if (pushUrls.length !== 1) return `has ${pushUrls.length} push URLs, expected 1`;
	return isAllowedPushUrl(pushUrls[0], pushPrefixes) ? null : "has a push URL that is not allowed";
}

function selectRemotes(remotes, name, denial) {
	if (name !== undefined) {
		const remote = remotes.find((candidate) => candidate.name === name);
		if (remote === undefined) throw new Error(`no such remote: ${name}`);
		const reason = denial(remote);
		if (reason !== null) throw new Error(`remote ${name} ${reason}`);
		return [remote];
	}
	const allowed = remotes.filter((remote) => denial(remote) === null);
	if (allowed.length === 0) {
		const reasons = remotes.map((remote) => `remote ${remote.name} ${denial(remote)}`);
		throw new Error(["no allowed remote", ...reasons].join("; "));
	}
	return allowed;
}

const listNames = (remotes) => remotes.map(({ name }) => name).join(", ");

/** @returns {Target[]} */
export function selectFetchTargets(remotes, { remote, branch }, fetchHosts) {
	const selected = selectRemotes(remotes, remote, (candidate) => fetchDenial(candidate, fetchHosts));
	if (branch !== undefined && selected.length > 1) {
		throw new Error(`branch requires an explicit remote, one of: ${listNames(selected)}`);
	}
	return selected.map(({ name, fetchUrls: [url] }) => ({ name, url }));
}

/** @returns {Target[]} */
export function selectPushTargets(remotes, { remote, allRemotes }, pushPrefixes) {
	const selected = selectRemotes(remotes, remote, (candidate) => pushDenial(candidate, pushPrefixes));
	if (!allRemotes && selected.length > 1) {
		throw new Error(`set allRemotes or an explicit remote, one of: ${listNames(selected)}`);
	}
	return selected.map(({ name, pushUrls: [url] }) => ({ name, url }));
}

function parsePackedRefLine(line) {
	const match = /^([0-9a-f]{40}) (.+)$/.exec(line);
	if (match === null) throw new Error("malformed packed-refs");
	return { oid: match[1], ref: match[2] };
}

/** @returns {Refs} */
export function parsePackedRefs(text) {
	const lines = text.split("\n").filter((line) => line !== "" && !/^[#^]/.test(line));
	return new Map(lines.map(parsePackedRefLine).map(({ ref, oid }) => [ref, oid]));
}

/** Removes refs and their peeled lines, and returns null when the text contains none of them. */
export function prunePackedRefs(text, pruned) {
	let dropping = false;
	const kept = text.split("\n").filter((line) => {
		if (line === "" || line.startsWith("#")) return true;
		if (!line.startsWith("^")) dropping = pruned.has(parsePackedRefLine(line).ref);
		return !dropping;
	}).join("\n");
	return kept === text ? null : kept;
}

export function parseLooseRef(text) {
	return /^([0-9a-f]{40})\n?$/.exec(text)?.[1] ?? null;
}

const isRemoteHead = (ref) => /^refs\/remotes\/[^/]+\/HEAD$/.test(ref);

/** Keeps the refs that Git can use for negotiation and pruning. @returns {Refs} */
export function selectSeedRefs(refs) {
	return new Map(
		[...refs].filter(([ref, oid]) => oid !== null && isOid(oid) && isValidRefName(ref) && !isRemoteHead(ref)),
	);
}

export function formatPackedRefs(refs) {
	const lines = [...refs]
		.sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
		.map(([ref, oid]) => `${oid} ${ref}\n`);
	return `# pack-refs with: sorted\n${lines.join("")}`;
}

export function diffRemoteRefs(before, after, remote) {
	const isTracked = (ref) => ref.startsWith(`refs/remotes/${remote}/`) && !isRemoteHead(ref);
	const updated = [...after].filter(([ref, oid]) => isTracked(ref) && before.get(ref) !== oid)
		.map(([ref, oid]) => ({ ref, oid, previous: before.get(ref) ?? null }));
	for (const { ref, oid } of updated) {
		if (!isValidRefName(ref) || oid === null || !isOid(oid)) {
			throw new Error(`Git fetched an invalid ref: ${JSON.stringify(ref)}`);
		}
	}
	return { updated, pruned: [...before.keys()].filter((ref) => isTracked(ref) && !after.has(ref)) };
}

function branchCommit(refs, branch) {
	const oid = refs.get(`refs/heads/${branch}`);
	if (oid === undefined) throw new Error(`no such branch: ${branch}`);
	if (oid === null || !isOid(oid)) throw new Error(`refs/heads/${branch} does not contain a commit ID`);
	return oid;
}

/** Returns the `--force-with-lease` option. An empty expected ID requires that the remote branch does not exist. */
export function leaseOption(refs, remote, branch) {
	const tracking = `refs/remotes/${remote}/${branch}`;
	const expected = refs.has(tracking) ? refs.get(tracking) : "";
	if (expected === null) throw new Error(`${tracking} does not contain a commit ID`);
	return `--force-with-lease=refs/heads/${branch}:${expected}`;
}

/** Quotes text for both TOML and revsets. JSON escapes are valid in both because the CLI rejects control characters. */
export const quote = (text) => JSON.stringify(text);

export function signingRevsets(target, email) {
	const commit = `commit_id(${target})`;
	const mine = `author_email(exact-i:${quote(email)}) & mutable()`;
	const unsigned = `((::${commit} & ~::remote_bookmarks()) & ~signed() & ${mine})`;
	const toSign = `((${unsigned}::${commit}) & ${mine})`;
	return { unsigned, toSign, resigned: `(${toSign} | (${unsigned}:: & signed() & ${mine}))` };
}

// Files

const absentAsNull = (promise) =>
	promise.catch((error) => {
		if (error.code === "ENOENT") return null;
		throw error;
	});

/** Returns whether the operation succeeded, and fails on errors other than the given codes. */
async function succeeds(promise, ...toleratedCodes) {
	try {
		await promise;
		return true;
	} catch (error) {
		if (toleratedCodes.includes(error.code)) return false;
		throw error;
	}
}

async function openRegularFile(path) {
	const handle = await open(path, READ_UNTRUSTED);
	try {
		if (!(await handle.stat()).isFile()) throw new Error(`not a regular file: ${path}`);
		return handle;
	} catch (error) {
		await handle.close();
		throw error;
	}
}

export async function readUntrustedFile(path, maxBytes) {
	const handle = await openRegularFile(path);
	try {
		const chunks = [];
		let size = 0;
		while (true) {
			const { bytesRead, buffer } = await handle.read(Buffer.allocUnsafe(64 * 1024));
			if (bytesRead === 0) return Buffer.concat(chunks);
			size += bytesRead;
			if (size > maxBytes) throw new Error(`file is larger than ${maxBytes} bytes: ${path}`);
			chunks.push(buffer.subarray(0, bytesRead));
		}
	} finally {
		await handle.close();
	}
}

const decodeUtf8 = (bytes) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
const readUntrustedText = async (path, maxBytes = MAX_FILE_BYTES) =>
	decodeUtf8(await readUntrustedFile(path, maxBytes));

async function withTempDir(body) {
	const dir = await mkdtemp(join(tmpdir(), "git-mcp-"));
	try {
		return await body(dir);
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

function withTempGitDir(body) {
	return withTempDir(async (dir) => {
		await writeFile(join(dir, "HEAD"), "ref: refs/heads/main\n");
		await writeFile(join(dir, "config"), "[core]\n\trepositoryformatversion = 0\n\tbare = true\n");
		await mkdir(join(dir, "refs"));
		await mkdir(join(dir, "objects"));
		return await body(dir);
	});
}

/** Holds `<target>.lock`, as Git does, while `body` computes the new content. A null result keeps the target as it is. */
async function withLockfile(target, body) {
	const lock = `${target}.lock`;
	const handle = await open(lock, CREATE_EXCLUSIVE, 0o644);
	let locked = true;
	try {
		const content = await body();
		if (content !== null) {
			await handle.writeFile(content);
			await handle.sync();
			await rename(lock, target);
			locked = false;
		}
	} finally {
		await handle.close();
		if (locked) await unlink(lock);
	}
}

/** Copies through a temporary file in the target directory, whose name `git gc` recognizes, then runs `publish`. */
async function installFile(source, target, publish) {
	const temporary = join(dirname(target), `tmp_obj_${randomBytes(8).toString("hex")}`);
	const input = await openRegularFile(source);
	try {
		const output = await open(temporary, CREATE_EXCLUSIVE, 0o444);
		let writer;
		try {
			writer = output.createWriteStream({ flush: true });
			await pipeline(input.createReadStream({ autoClose: false }), writer);
			await publish(temporary, target);
		} finally {
			if (writer === undefined) await output.close();
			await rm(temporary, { force: true });
		}
	} finally {
		await input.close();
	}
}

const linkIfAbsent = (temporary, target) => succeeds(link(temporary, target), "EEXIST");

export async function installObjects(sourceDir, targetDir) {
	for (const dir of await readdir(sourceDir)) {
		if (dir !== "pack" && !/^[0-9a-f]{2}$/.test(dir)) continue;
		await mkdir(join(targetDir, dir), { recursive: true });
		const names = await readdir(join(sourceDir, dir));
		const install = (name, publish) => installFile(join(sourceDir, dir, name), join(targetDir, dir, name), publish);
		if (dir !== "pack") {
			for (const name of names.filter((name) => /^[0-9a-f]{38}$/.test(name))) await install(name, linkIfAbsent);
			continue;
		}
		for (const pack of new Set(names.map((name) => /^(pack-[0-9a-f]{40})\.(?:pack|idx)$/.exec(name)?.[1]))) {
			if (pack === undefined) continue;
			if (await absentAsNull(lstat(join(targetDir, dir, `${pack}.idx`))) !== null) continue;
			// Git finds a pack through its index, so the index must come last.
			await install(`${pack}.pack`, rename);
			try {
				await install(`${pack}.idx`, rename);
			} catch (error) {
				await rm(join(targetDir, dir, `${pack}.pack`), { force: true });
				throw error;
			}
		}
	}
}

// Refs

/** @returns {Promise<Refs>} */
export async function readRefs(gitDir) {
	const loose = new Map();
	for (const namespace of ["refs/heads", "refs/remotes", "refs/tags"]) {
		const entries = await absentAsNull(readdir(join(gitDir, namespace), { recursive: true, withFileTypes: true }));
		for (const entry of entries ?? []) {
			if (entry.isDirectory() || entry.name.endsWith(".lock")) continue;
			const path = join(entry.parentPath, entry.name);
			const text = await absentAsNull(readUntrustedText(path));
			if (text !== null) loose.set(relative(gitDir, path), parseLooseRef(text));
		}
	}
	// Git packs a ref before it deletes the loose file, so this order cannot miss a ref.
	const packed = await absentAsNull(readUntrustedText(join(gitDir, "packed-refs"), MAX_PACKED_REFS_BYTES));
	return new Map([...parsePackedRefs(packed ?? ""), ...loose]);
}

const removeEmptyDir = (dir) => succeeds(rmdir(dir), "ENOENT", "ENOTDIR", "ENOTEMPTY");

export async function writeLooseRef(gitDir, ref, oid) {
	const path = join(gitDir, ref);
	await mkdir(dirname(path), { recursive: true });
	await removeEmptyDir(path);
	await withLockfile(path, async () => `${oid}\n`);
}

async function removeEmptyParents(path, stop) {
	for (let dir = dirname(path); dir !== stop; dir = dirname(dir)) {
		if (!(await removeEmptyDir(dir))) return;
	}
}

export async function pruneRemoteRefs(gitDir, remote, pruned) {
	if (pruned.length === 0) return;
	// A loose ref hides its packed value, so the packed value must go first.
	const packedPath = join(gitDir, "packed-refs");
	if (await absentAsNull(lstat(packedPath)) !== null) {
		await withLockfile(packedPath, async () => {
			return prunePackedRefs(await readUntrustedText(packedPath, MAX_PACKED_REFS_BYTES), new Set(pruned));
		});
	}
	for (const ref of pruned) {
		const path = join(gitDir, ref);
		if (await absentAsNull(lstat(path)) !== null) {
			await withLockfile(path, async () => {
				await succeeds(unlink(path), "ENOENT");
				return null;
			});
			await removeEmptyParents(path, join(gitDir, "refs/remotes", remote));
		}
		// Git cannot create <ref>/<child> while a reflog file for <ref> remains.
		const reflog = join(gitDir, "logs", ref);
		await succeeds(unlink(reflog), "ENOENT", "ENOTDIR", "EISDIR");
		await removeEmptyParents(reflog, join(gitDir, "logs/refs/remotes", remote));
	}
}

// Processes

const unreapedChildren = new Set();
let stopping = false;

function killGroup(child) {
	// After the child is reaped, the kernel can give its process group ID to another process.
	if (!unreapedChildren.has(child)) return;
	try {
		process.kill(-child.pid, "SIGKILL");
	} catch (error) {
		if (error.code !== "ESRCH") throw error;
	}
}

function childEnv(extra) {
	const { HOME, USER, SSH_AUTH_SOCK } = process.env;
	const inherited = Object.entries({ HOME, USER, SSH_AUTH_SOCK }).filter(([, value]) => value !== undefined);
	return { PATH: "/usr/bin:/bin", LANG: "C", LC_ALL: "C", ...Object.fromEntries(inherited), ...extra };
}

/** Runs a command in its own process group and returns its stdout. */
export function run(file, args, { cwd, env, timeoutMs, input = "" }) {
	if (stopping) throw new Error("server is shutting down");
	const { promise, resolve, reject } = Promise.withResolvers();
	const child = spawn(file, args, { cwd, env, detached: true, stdio: "pipe" });
	if (child.pid !== undefined) unreapedChildren.add(child);
	const name = basename(file);
	let failure = null;
	const abort = (reason) => {
		failure ??= `${name} ${reason}`;
		killGroup(child);
		// A process that left the group can hold the pipes open.
		for (const stream of child.stdio) stream.destroy();
	};
	const timer = setTimeout(() => abort(`timed out after ${timeoutMs / 1000} seconds`), timeoutMs);
	const collect = (stream) => {
		const chunks = [];
		let size = 0;
		stream.on("data", (chunk) => {
			size += chunk.length;
			if (size > MAX_OUTPUT_BYTES) abort(`wrote more than ${MAX_OUTPUT_BYTES} bytes`);
			else chunks.push(chunk);
		});
		return () => Buffer.concat(chunks);
	};
	const stdout = collect(child.stdout);
	const stderr = collect(child.stderr);
	child.on("exit", () => unreapedChildren.delete(child));
	child.on("error", (error) => {
		clearTimeout(timer);
		reject(error);
	});
	child.on("close", (code, signal) => {
		clearTimeout(timer);
		if (failure === null && code === 0) return resolve(stdout());
		const reason = failure ?? `${name} failed (${signal ?? `exit ${code}`})`;
		const detail = stderr().toString().trim().slice(-MAX_ERROR_CHARS);
		reject(new Error(detail === "" ? reason : `${reason}: ${detail}`));
	});
	// The exit status reports a child that stops before it reads all input.
	child.stdin.on("error", () => {});
	child.stdin.end(input);
	return promise;
}

const ISOLATED_GIT_CONFIG = { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };

const SSH_COMMAND = [
	"/usr/bin/ssh",
	"BatchMode=yes",
	"StrictHostKeyChecking=yes",
	"ClearAllForwardings=yes",
	"ForwardAgent=no",
	"ForwardX11=no",
	"PermitLocalCommand=no",
	"ControlMaster=no",
	"ControlPath=none",
].join(" -o ");

const GIT_LOCKOUTS = [
	"core.hooksPath=/dev/null",
	"core.fsmonitor=false",
	"fetch.fsckObjects=true",
	"protocol.allow=never",
	"protocol.https.allow=always",
	"protocol.ssh.allow=always",
	"http.followRedirects=false",
	"pack.writeReverseIndex=false",
	`core.sshCommand=${SSH_COMMAND}`,
	"gc.auto=0",
	"maintenance.auto=false",
].flatMap((setting) => ["-c", setting]);

function git(gitDir, args, { env, input, timeoutMs }) {
	return run("/usr/bin/git", [...GIT_LOCKOUTS, ...args], {
		cwd: gitDir,
		env: childEnv({ ...ISOLATED_GIT_CONFIG, GIT_TERMINAL_PROMPT: "0", GIT_DIR: gitDir, ...env }),
		input,
		timeoutMs,
	});
}

const JJ_BASE_LOCKOUTS = {
	"git.executable-path": "/bin/false",
	"fsmonitor.backend": "none",
	"ui.paginate": "never",
	"ui.pager": "/bin/false",
	"ui.editor": "/bin/false",
	"ui.diff-formatter": ":summary",
	"signing.backends.ssh.program": "/usr/bin/ssh-keygen",
	"signing.backends.gpg.program": "/bin/false",
	"signing.backends.gpgsm.program": "/bin/false",
};

const jjConfigFlags = (settings) =>
	Object.entries(settings).flatMap(([setting, value]) => ["--config", `${setting}=${quote(value)}`]);

function jjLockouts({ key, name, email }) {
	return jjConfigFlags({
		...JJ_BASE_LOCKOUTS,
		"signing.backend": "ssh",
		"signing.behavior": "keep",
		"signing.key": key,
		"user.name": name,
		"user.email": email,
	});
}

function expandHome(path) {
	if (path !== "~" && !path.startsWith("~/")) return path;
	if (!process.env.HOME || !isAbsolute(process.env.HOME)) {
		throw new Error("cannot expand \"~\" in jj config signing.key without an absolute HOME");
	}
	return path === "~" ? process.env.HOME : join(process.env.HOME, path.slice(2));
}

async function resolveJjConfig() {
	const configRoot = process.env.XDG_CONFIG_HOME && isAbsolute(process.env.XDG_CONFIG_HOME)
		? process.env.XDG_CONFIG_HOME
		: process.env.HOME && isAbsolute(process.env.HOME)
		? join(process.env.HOME, ".config")
		: null;
	if (configRoot === null) return null;
	const configPath = join(configRoot, "jj", "config.toml");
	if (await absentAsNull(lstat(configPath)) === null) return null;
	return await readUntrustedFile(await realpath(configPath), MAX_FILE_BYTES);
}

/** @returns {Promise<Signing | null>} */
async function readJjSigning(root, jjConfig, configHome) {
	const snapshot = join(configHome, "user.toml");
	await writeFile(snapshot, jjConfig, { mode: 0o600 });
	const globals = [
		"-R",
		root,
		"--no-pager",
		"--color=never",
		"--ignore-working-copy",
		"--config-file",
		snapshot,
		...jjConfigFlags(JJ_BASE_LOCKOUTS),
	];
	const env = childEnv({ ...ISOLATED_GIT_CONFIG, XDG_CONFIG_HOME: configHome, JJ_CONFIG: "/dev/null" });
	const getSetting = async (name) => {
		try {
			const output = await run("/usr/bin/jj", [...globals, "config", "get", name], {
				cwd: configHome,
				env,
				timeoutMs: LOCAL_TIMEOUT_MS,
			});
			return decodeUtf8(output).replace(/\n$/, "");
		} catch (error) {
			if (error.message.includes(`Value not found for ${name}`)) return null;
			throw error;
		}
	};

	const backend = await getSetting("signing.backend");
	if (backend === null || backend === "none") return null;
	if (backend !== "ssh") throw new Error(`unsupported jj config signing.backend: ${backend}`);
	const rawKey = await getSetting("signing.key");
	const name = await getSetting("user.name");
	const email = await getSetting("user.email");
	for (const [label, value] of [["signing.key", rawKey], ["user.name", name], ["user.email", email]]) {
		if (value === null || !/^[^\x00-\x1f\x7f-\x9f]+$/.test(value)) {
			throw new Error(`jj config ${label} must be non-empty and must not contain control characters`);
		}
	}
	const expandedKey = expandHome(rawKey);
	if (!isAbsolute(expandedKey)) throw new Error(`jj config signing.key must be an absolute path: ${rawKey}`);
	const key = await realpath(expandedKey);
	await (await openRegularFile(key)).close();
	return { key, name, email };
}

// Repository

async function assertDirectory(path) {
	if (!(await lstat(path)).isDirectory()) throw new Error(`not a directory: ${path}`);
}

async function resolveLinkedGitDir(worktree) {
	const pointerPath = join(worktree, ".git");
	const pointer = /^gitdir: ([^\n]+)\n?$/.exec(await readUntrustedText(pointerPath));
	if (pointer === null) throw new Error(`malformed worktree pointer: ${pointerPath}`);
	const linkedDir = await realpath(resolve(worktree, pointer[1]));
	await assertDirectory(linkedDir);
	const readPath = async (name) =>
		resolve(linkedDir, (await readUntrustedText(join(linkedDir, name))).replace(/\n$/, ""));

	const gitDir = await realpath(await readPath("commondir"));
	const worktrees = join(gitDir, "worktrees");
	if (basename(gitDir) !== ".git" || dirname(linkedDir) !== worktrees) {
		throw new Error(`not a linked worktree of a .git directory: ${worktree}`);
	}
	await assertDirectory(worktrees);
	if (await realpath(await readPath("gitdir")) !== pointerPath) {
		throw new Error(`worktree and repository do not point to each other: ${worktree}`);
	}
	return gitDir;
}

/** @returns {Promise<RepoLocation>} */
export async function locateRepo(cwd) {
	let dir = await realpath(cwd);
	let dotGit;
	while ((dotGit = await absentAsNull(lstat(join(dir, ".git")))) === null) {
		if (dir === dirname(dir)) throw new Error(`not in a Git repository: ${cwd}`);
		dir = dirname(dir);
	}
	if (!dotGit.isDirectory() && !dotGit.isFile()) throw new Error(`.git must be a directory or a regular file: ${dir}`);
	const gitDir = dotGit.isDirectory() ? join(dir, ".git") : await resolveLinkedGitDir(dir);
	const root = dirname(gitDir);
	// Git splits the alternate object directories at colons.
	if (gitDir.includes(":")) throw new Error(`repository path must not contain ":": ${root}`);
	return { root, gitDir };
}

/**
 * Returns the roots of the repositories that contain the MCP roots. An MCP root without a supported repository grants
 * no access.
 */
export async function locateSessionRepos(uris) {
	const results = await Promise.allSettled(uris.map(async (uri) => (await locateRepo(fileURLToPath(uri))).root));
	const repos = results.filter(({ status }) => status === "fulfilled").map(({ value }) => value);
	if (repos.length === 0) {
		const reasons = results.map(({ reason }) => reason.message);
		throw new Error(["no MCP root is in a supported Git repository", ...reasons].join("; "));
	}
	return new Set(repos);
}

async function assertPlainTree(root, isForbidden, shouldDescend = () => true) {
	await assertDirectory(root);
	const pending = [{ dir: root, depth: 0 }];
	while (pending.length > 0) {
		const { dir, depth } = pending.pop();
		if (depth > MAX_TREE_DEPTH) throw new Error(`directory is too deep: ${dir}`);
		// Other Git and jj processes can remove entries during the walk.
		for (const entry of await absentAsNull(readdir(dir, { withFileTypes: true })) ?? []) {
			const path = join(dir, entry.name);
			if (path.includes("\ufffd")) throw new Error(`file name is not UTF-8: ${path}`);
			if (isForbidden(path)) throw new Error(`unsupported repository file: ${path}`);
			const kind = entry.isFile() || entry.isDirectory() ? entry : await absentAsNull(lstat(path));
			if (kind === null) continue;
			if (kind.isDirectory()) {
				if (shouldDescend(path)) pending.push({ dir: path, depth: depth + 1 });
			} else if (!kind.isFile()) {
				throw new Error(`not a regular file or directory: ${path}`);
			}
		}
	}
}

/** Rejects repository files that can redirect Git or jj, and returns whether the repository has a colocated jj repo. */
export async function assertSafeRepo({ root, gitDir }) {
	const redirects = new Set(["commondir", "gitdir", "objects/info/alternates"].map((path) => join(gitDir, path)));
	const objectsDir = join(gitDir, "objects");
	// Skip loose-object fanout buckets (objects/00..ff): colocated jj repos accumulate millions
	// of loose objects. Git and jj never load config, hooks, or alternates from them, only parse
	// zlib-framed object streams on read, and write new loose objects via temp files without
	// following a symlink at the destination path.
	const shouldDescend = (path) => !(dirname(path) === objectsDir && /^[0-9a-f]{2}$/.test(basename(path)));
	await assertPlainTree(gitDir, (path) => redirects.has(path) || basename(path) === "config.worktree", shouldDescend);

	const jjDir = join(root, ".jj");
	if (await absentAsNull(lstat(jjDir)) === null) return false;
	const configs = new Set(["repo/config.toml", "workspace-config.toml"].map((path) => join(jjDir, path)));
	await assertPlainTree(jjDir, (path) => configs.has(path));
	await assertDirectory(join(jjDir, "repo"));
	for (const path of ["repo/config-id", "workspace-config-id"]) {
		const id = await absentAsNull(readUntrustedText(join(jjDir, path)));
		if (id !== null && !/^[0-9a-f]+$/.test(id)) throw new Error(`malformed jj config ID: ${join(jjDir, path)}`);
	}
	for (const [path, expected] of [["repo/store/type", "git"], ["repo/store/git_target", "../../../.git"]]) {
		if (await readUntrustedText(join(jjDir, path)) !== expected) {
			throw new Error(`jj repository is not colocated: ${join(jjDir, path)} must contain ${expected}`);
		}
	}
	return true;
}

/** @returns {Promise<Remote[]>} */
export async function readRemotes(gitDir) {
	const input = await readUntrustedFile(join(gitDir, "config"), MAX_FILE_BYTES);
	const args = ["config", "--file", "-", "--no-includes", "--list", "--null"];
	return parseRemotes(
		decodeUtf8(await withTempGitDir((dir) => git(dir, args, { input, timeoutMs: LOCAL_TIMEOUT_MS }))),
	);
}

// Tools

async function fetchRemote({ gitDir }, { name, url }, branch) {
	return await withTempGitDir(async (dir) => {
		const before = selectSeedRefs(await readRefs(gitDir));
		await writeFile(join(dir, "packed-refs"), formatPackedRefs(before));
		const pattern = branch ?? "*";
		const prune = branch === undefined ? ["--prune"] : [];
		const refspec = `+refs/heads/${pattern}:refs/remotes/${name}/${pattern}`;
		await git(dir, ["fetch", "--quiet", "--no-tags", ...prune, "--", url, refspec], {
			env: { GIT_ALTERNATE_OBJECT_DIRECTORIES: join(gitDir, "objects") },
			timeoutMs: NETWORK_TIMEOUT_MS,
		});
		const changes = diffRemoteRefs(before, await readRefs(dir), name);
		await installObjects(join(dir, "objects"), join(gitDir, "objects"));
		await pruneRemoteRefs(gitDir, name, changes.pruned);
		for (const { ref, oid } of changes.updated) await writeLooseRef(gitDir, ref, oid);
		return changes;
	});
}

function describeChanges({ updated, pruned }) {
	const lines = [
		...pruned.map((ref) => `pruned ${ref}`),
		...updated.map(({ ref, oid, previous }) => `updated ${ref} ${previous ?? "(new)"} -> ${oid}`),
	];
	if (lines.length === 0) return "up to date";
	const hidden = lines.length - MAX_REPORTED_REFS;
	return [...lines.slice(0, MAX_REPORTED_REFS), ...(hidden > 0 ? [`and ${hidden} more`] : [])].join("\n");
}

async function fetchTool(policy, repo, remotes, args) {
	const lines = [];
	let isError = false;
	for (const target of selectFetchTargets(remotes, args, policy.fetchHosts)) {
		try {
			lines.push(`${target.name}: ${describeChanges(await fetchRemote(repo, target, args.branch))}`);
		} catch (error) {
			isError = true;
			lines.push(`${target.name}: fetch failed: ${error.message}`);
		}
	}
	return { text: lines.join("\n"), isError };
}

/** Signs the caller's unpublished commits up to `target`, and returns the ID that `target` has afterwards. */
async function signStack({ root }, jjConfig, target) {
	return await withTempDir(async (configHome) => {
		const signing = await readJjSigning(root, jjConfig, configHome);
		if (signing === null) return target;
		const globals = ["-R", root, "--no-pager", "--color=never", "--ignore-working-copy", ...jjLockouts(signing)];
		const env = childEnv({ ...ISOLATED_GIT_CONFIG, XDG_CONFIG_HOME: configHome, JJ_CONFIG: "/dev/null" });
		const jj = (...args) =>
			run("/usr/bin/jj", [...globals, ...args], { cwd: configHome, env, timeoutMs: LOCAL_TIMEOUT_MS });
		const query = async (revset, property) => {
			const output = await jj("log", "--no-graph", "-r", revset, "-T", `${property} ++ "\\n"`);
			return decodeUtf8(output).split("\n").slice(0, -1);
		};
		const resolveChange = async (changeId) => {
			const commits = await query(`change_id(${changeId})`, "commit_id");
			if (commits.length !== 1) throw new Error(`change ${changeId} has ${commits.length} visible commits, expected 1`);
			return commits[0];
		};

		await jj("git", "import");
		const [changeId] = await query(`commit_id(${target})`, "change_id");
		if (typeof changeId !== "string" || !/^[k-z]+$/.test(changeId)) {
			throw new Error(`jj returned an invalid change ID for ${target}`);
		}
		if (await resolveChange(changeId) !== target) {
			throw new Error(`${target} is not the visible commit of change ${changeId}`);
		}

		const { unsigned, toSign, resigned } = signingRevsets(target, signing.email);
		if ((await query(unsigned, "commit_id")).length === 0) return target;
		const { length } = await query(resigned, "commit_id");
		if (length > MAX_SIGNED_COMMITS) {
			throw new Error(`refusing to sign ${length} commits, the limit is ${MAX_SIGNED_COMMITS}`);
		}
		await jj("sign", "-r", toSign);
		const signed = await resolveChange(changeId);
		try {
			await jj("git", "export");
		} catch (error) {
			throw new Error(`signed ${target} as ${signed}, but the export to Git failed: ${error.message}`);
		}
		return signed;
	});
}

async function syncTrackingRef(gitDir, remote, branch, oid) {
	const tracking = `refs/remotes/${remote}/${branch}`;
	const isConflict = (ref) => ref.startsWith(`${tracking}/`) || tracking.startsWith(`${ref}/`);
	const conflict = [...(await readRefs(gitDir)).keys()].find(isConflict);
	if (conflict !== undefined) throw new Error(`${conflict} conflicts with ${tracking}, fetch ${remote} to prune it`);
	await writeLooseRef(gitDir, tracking, oid);
}

async function pushTool(policy, repo, remotes, { branch, commit, forceWithLease, ...selection }) {
	const targets = selectPushTargets(remotes, selection, policy.pushPrefixes);
	const refs = await readRefs(repo.gitDir);
	const pushes = targets.map((target) => ({
		...target,
		lease: forceWithLease ? [leaseOption(refs, target.name, branch)] : [],
	}));
	const target = commit ?? branchCommit(refs, branch);
	const pushed = repo.hasJj && policy.jjConfig !== null ? await signStack(repo, policy.jjConfig, target) : target;

	const lines = pushed === target ? [] : [`signed ${target} as ${pushed}`];
	let isError = false;
	for (const { name, url, lease } of pushes) {
		try {
			await withTempGitDir((dir) =>
				git(dir, ["push", ...lease, "--", url, `${pushed}:refs/heads/${branch}`], {
					env: { GIT_OBJECT_DIRECTORY: join(repo.gitDir, "objects") },
					timeoutMs: NETWORK_TIMEOUT_MS,
				})
			);
		} catch (error) {
			isError = true;
			lines.push(`${name}: push of ${pushed} failed: ${error.message}`);
			continue;
		}
		lines.push(`${name}: pushed ${pushed} to refs/heads/${branch}`);
		try {
			await syncTrackingRef(repo.gitDir, name, branch, pushed);
		} catch (error) {
			isError = true;
			lines.push(`${name}: the push succeeded, but the local tracking ref was not updated: ${error.message}`);
		}
	}
	return { text: lines.join("\n"), isError };
}

const repoLocks = new Map();

async function withRepoLock(root, body) {
	const result = (repoLocks.get(root) ?? Promise.resolve()).then(body);
	const settled = result.catch(() => {});
	repoLocks.set(root, settled);
	try {
		return await result;
	} finally {
		if (repoLocks.get(root) === settled) repoLocks.delete(root);
	}
}

const CWD_SCHEMA = { type: "string", description: "Absolute path in the repository or one of its worktrees" };

const TOOLS = [
	{
		name: "fetch",
		description:
			"Fetch branches from the allowed remotes and update refs/remotes. Without a branch, also prune deleted branches. Working trees and local branches stay as they are.",
		inputSchema: {
			type: "object",
			properties: {
				cwd: CWD_SCHEMA,
				remote: { type: "string", description: "Remote name. Default: all allowed remotes" },
				branch: { type: "string", description: "Fetch only this branch" },
			},
			required: ["cwd"],
			additionalProperties: false,
		},
		parse: parseFetchArguments,
		execute: fetchTool,
	},
	{
		name: "push",
		description:
			"Push one commit to a branch on the allowed remotes. In a colocated jj repository, first sign the unpublished commits, which changes their commit IDs.",
		inputSchema: {
			type: "object",
			properties: {
				cwd: CWD_SCHEMA,
				branch: { type: "string", description: "Destination branch name" },
				commit: { type: "string", description: "Full commit ID to push. Default: the local branch" },
				remote: { type: "string", description: "Remote name. Default: the only allowed remote" },
				allRemotes: { type: "boolean", description: "Push to all allowed remotes" },
				forceWithLease: {
					type: "boolean",
					description:
						"Replace the remote branch if it still matches the last fetch. Not allowed on main, master, or trunk",
				},
			},
			required: ["cwd", "branch"],
			additionalProperties: false,
		},
		parse: parsePushArguments,
		execute: pushTool,
	},
];

async function listSessionRepos({ client, supportsRoots }) {
	if (!supportsRoots) throw new Error("the MCP client does not support roots, so no repository is allowed");
	return await locateSessionRepos(parseRoots(await client.request("roots/list", ROOTS_TIMEOUT_MS)));
}

async function callTool(policy, session, { parse, execute }, rawArguments) {
	try {
		const { cwd, ...args } = parse(rawArguments);
		const sessionRepos = await listSessionRepos(session);
		const repo = await locateRepo(cwd);
		if (!sessionRepos.has(repo.root)) throw new Error(`repository is not in the MCP roots: ${repo.root}`);
		const { text, isError } = await withRepoLock(repo.root, async () => {
			const hasJj = await assertSafeRepo(repo);
			return await execute(policy, { ...repo, hasJj }, await readRemotes(repo.gitDir), args);
		});
		return { content: [{ type: "text", text }], isError };
	} catch (error) {
		return { content: [{ type: "text", text: error.message }], isError: true };
	}
}

// MCP

const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2024-11-05"];

class RpcError extends Error {
	constructor(code, message) {
		super(message);
		this.code = code;
	}
}

/** Sends requests to the MCP client and matches the responses to them. */
export function createClient(send) {
	const waiting = new Map();
	let nextId = 0;
	return {
		async request(method, timeoutMs) {
			if (stopping) throw new Error("server is shutting down");
			const id = ++nextId;
			const { promise, resolve, reject } = Promise.withResolvers();
			const fail = (reason) => reject(new Error(`${method} ${reason}`));
			const timer = setTimeout(() => {
				fail(`timed out after ${timeoutMs / 1000} seconds`);
				send({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: id, reason: "timeout" } });
			}, timeoutMs);
			waiting.set(id, { resolve, fail });
			try {
				send({ jsonrpc: "2.0", id, method });
				return await promise;
			} finally {
				clearTimeout(timer);
				waiting.delete(id);
			}
		},
		/** Ignores a response without a waiting request, because it can arrive after the timeout. */
		receive({ id, result, error }) {
			if (error === undefined) waiting.get(id)?.resolve(result);
			else waiting.get(id)?.fail(`failed: ${JSON.stringify(error)}`);
		},
		close() {
			for (const { fail } of waiting.values()) fail("was interrupted by the server shutdown");
		},
	};
}

async function handleRequest(policy, session, method, params) {
	switch (method) {
		case "initialize": {
			const roots = params?.capabilities?.roots;
			session.supportsRoots = typeof roots === "object" && roots !== null;
			return {
				protocolVersion: PROTOCOL_VERSIONS.includes(params?.protocolVersion)
					? params.protocolVersion
					: PROTOCOL_VERSIONS[0],
				capabilities: { tools: {} },
				serverInfo: { name: "git-mcp", version: "1.0.0" },
			};
		}
		case "ping":
			return {};
		case "tools/list":
			return {
				tools: TOOLS.map(({ name, description, inputSchema }) => ({
					name,
					description,
					inputSchema,
					// T3 Code passes eagerMcpServers: ["t3-code"], so mark these two tools always-loaded.
					_meta: { "antigravity/alwaysLoad": true },
				})),
			};
		case "tools/call": {
			const tool = TOOLS.find(({ name }) => name === params?.name);
			if (tool === undefined) throw new RpcError(-32602, `unknown tool: ${params?.name}`);
			return await callTool(policy, session, tool, params.arguments);
		}
		default:
			throw new RpcError(-32601, `unknown method: ${method}`);
	}
}

function parseMessage(line) {
	let message;
	try {
		message = JSON.parse(line);
	} catch {
		throw new RpcError(-32700, "invalid JSON");
	}
	if (message?.jsonrpc !== "2.0") throw new RpcError(-32600, "invalid request");
	const isResponse = message.method === undefined
		&& Object.hasOwn(message, "result") !== Object.hasOwn(message, "error");
	if (isResponse) return message;
	const isId = message.id === undefined || typeof message.id === "string" || typeof message.id === "number";
	if (typeof message.method !== "string" || !isId) throw new RpcError(-32600, "invalid request");
	return message;
}

async function respond(policy, session, line) {
	let id = null;
	try {
		const message = parseMessage(line);
		if (message.method === undefined) {
			session.client.receive(message);
			return null;
		}
		if (message.id === undefined) return null;
		id = message.id;
		return { jsonrpc: "2.0", id, result: await handleRequest(policy, session, message.method, message.params) };
	} catch (error) {
		return {
			jsonrpc: "2.0",
			id,
			error: { code: error instanceof RpcError ? error.code : -32603, message: error.message },
		};
	}
}

function serve(policy) {
	const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
	const session = { client: createClient(send), supportsRoots: false };
	const pending = new Set();
	const shutDown = async () => {
		if (stopping) return;
		stopping = true;
		for (const child of unreapedChildren) killGroup(child);
		session.client.close();
		await Promise.all(pending);
		process.exit();
	};
	const handleLine = async (line) => {
		const response = await respond(policy, session, line);
		if (response !== null) send(response);
	};

	let buffered = "";
	process.stdin.setEncoding("utf8");
	process.stdin.on("data", (chunk) => {
		const lines = (buffered + chunk).split("\n");
		buffered = lines.pop();
		for (const line of lines.filter((line) => line.trim() !== "")) {
			const task = handleLine(line).finally(() => pending.delete(task));
			pending.add(task);
		}
	});
	process.stdin.on("end", shutDown);
	process.stdout.on("error", shutDown);
	for (const signal of ["SIGHUP", "SIGINT", "SIGTERM"]) process.on(signal, shutDown);
}

/** @returns {Promise<Policy>} */
async function loadPolicy(argv) {
	return { ...parseCli(argv), jjConfig: await resolveJjConfig() };
}

if (import.meta.main) {
	try {
		serve(await loadPolicy(process.argv.slice(2)));
	} catch (error) {
		console.error(`git-mcp: ${error.message}`);
		process.exitCode = 1;
	}
}
