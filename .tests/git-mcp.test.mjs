import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
	chmodSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { describe, test } from "node:test";
import { pathToFileURL } from "node:url";
import * as gitMcp from "../antigravity/.local/bin/git-mcp.mjs";

const SERVER = resolve(import.meta.dirname, "../antigravity/.local/bin/git-mcp.mjs");
const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);
const ZERO = "0".repeat(40);

const ENV = {
	PATH: "/usr/bin:/bin",
	HOME: "/nonexistent",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_CONFIG_GLOBAL: "/dev/null",
	GIT_AUTHOR_NAME: "Me",
	GIT_AUTHOR_EMAIL: "me@example.com",
	GIT_COMMITTER_NAME: "Me",
	GIT_COMMITTER_EMAIL: "me@example.com",
};

const git = (cwd, ...args) =>
	execFileSync("/usr/bin/git", args, { cwd, env: ENV, encoding: "utf8", stdio: "pipe" }).trim();

function commit(repo, message, env = {}) {
	execFileSync("/usr/bin/git", ["commit", "--quiet", "--allow-empty", "-m", message], {
		cwd: repo,
		env: { ...ENV, ...env },
	});
	return git(repo, "rev-parse", "HEAD");
}

/** Creates `ws/` for repositories, `remotes/` for bare remotes, and `tmp/` for the temporary files of the server. */
function sandbox(t) {
	const root = realpathSync(mkdtempSync(join(tmpdir(), "git-mcp-test-")));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const dir of ["ws", "remotes", "tmp"]) mkdirSync(join(root, dir));
	return root;
}

function initRepo(root, name = "repo") {
	const repo = join(root, "ws", name);
	git(root, "init", "--quiet", "--initial-branch=main", repo);
	return repo;
}

/** Creates `remotes/me/<name>.git`, which the fake SSH command serves as `git@host:me/<name>.git`. */
function addRemote(root, repo, name) {
	const bare = join(root, `remotes/me/${name}.git`);
	git(root, "init", "--quiet", "--bare", "--initial-branch=main", bare);
	git(repo, "remote", "add", name, `git@host:me/${name}.git`);
	return bare;
}

function jj(root, repo, ...args) {
	writeFileSync(join(root, "jj.toml"), "user.name = \"Me\"\nuser.email = \"me@example.com\"\n");
	const env = { ...ENV, XDG_CONFIG_HOME: join(root, "xdg"), JJ_CONFIG: join(root, "jj.toml") };
	return execFileSync("/usr/bin/jj", ["--no-pager", "--color=never", ...args], {
		cwd: repo,
		env,
		encoding: "utf8",
		stdio: "pipe",
	});
}

/** Creates a key pair and an XDG jj config, returning server env that loads it. */
function signingEnv(root, { keyPath = join(root, "key.pub"), configText } = {}) {
	execFileSync("/usr/bin/ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(root, "key")]);
	const xdg = join(root, "server-xdg");
	mkdirSync(join(xdg, "jj"), { recursive: true });
	writeFileSync(
		join(xdg, "jj", "config.toml"),
		configText ?? `[user]
name = "Me"
email = "me@example.com"

[signing]
backend = "ssh"
key = ${JSON.stringify(keyPath)}
`,
	);
	return { XDG_CONFIG_HOME: xdg };
}

const isSigned = (repo, revision) => /^gpgsig /m.test(git(repo, "cat-file", "commit", revision));

const ROOTS_CLIENT = { roots: {} };
const listRoots = (...paths) => () => ({ result: { roots: paths.map((path) => ({ uri: pathToFileURL(path).href })) } });

/**
 * Starts the server in a mount namespace where /usr/bin/ssh runs Git against `remotes/` and logs its arguments.
 * `answerRoots` returns the result or error of each `roots/list` request, or null to leave it unanswered.
 */
function startServer(
	t,
	root,
	{
		flags = [],
		env = {},
		sshPrelude = "",
		capabilities = ROOTS_CLIENT,
		answerRoots = listRoots(join(root, "ws/repo")),
	} = {},
) {
	const ssh = join(root, "ssh");
	writeFileSync(
		ssh,
		`#!/bin/sh
printf '%s\\n' "$*" >> '${root}/ssh.log'
env > '${root}/ssh.env'
${sshPrelude}
for command; do :; done
cd '${root}/remotes' && eval "git \${command#git-}"
`,
	);
	chmodSync(ssh, 0o755);
	const server = [
		process.execPath,
		SERVER,
		"--allow-fetch-host",
		"host",
		"--allow-push",
		"git@host:me/",
	];
	const child = spawn(
		"/usr/bin/bwrap",
		["--dev-bind", "/", "/", "--ro-bind", ssh, "/usr/bin/ssh", ...server, ...flags],
		{
			env: { PATH: process.env.PATH, HOME: "/nonexistent", TMPDIR: join(root, "tmp"), ...env },
			stdio: ["pipe", "pipe", "inherit"],
		},
	);
	t.after(() => child.kill("SIGKILL"));
	const waiting = new Map();
	const failWaiting = (error) => {
		for (const { reject } of waiting.values()) reject(error);
		waiting.clear();
	};
	child.on("error", failWaiting);
	child.on("exit", (code, signal) => failWaiting(new Error(`server exited (${signal ?? `exit ${code}`})`)));
	createInterface({ input: child.stdout }).on("line", (line) => {
		const response = JSON.parse(line);
		if (response.method === "roots/list") {
			const answer = answerRoots();
			if (answer !== null) child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: response.id, ...answer })}\n`);
			return;
		}
		const pending = waiting.get(response.id);
		waiting.delete(response.id);
		pending?.resolve(response);
	});
	let nextId = 0;
	const request = (method, params) => {
		const { promise, resolve, reject } = Promise.withResolvers();
		waiting.set(++nextId, { resolve, reject });
		child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: nextId, method, params })}\n`);
		return promise;
	};
	request("initialize", { protocolVersion: "2025-11-25", capabilities }).catch(() => {});
	const call = async (name, args) => {
		const { result } = await request("tools/call", { name, arguments: args });
		return { text: result.content[0].text, isError: result.isError };
	};
	return { child, request, call };
}

/** Sends raw stdin to a server and returns its first `count` response lines. */
async function exchange(t, input, count) {
	const child = spawn(process.execPath, [SERVER], {
		env: { PATH: process.env.PATH, HOME: "/nonexistent" },
		stdio: ["pipe", "pipe", "inherit"],
	});
	t.after(() => child.kill("SIGKILL"));
	child.stdin.write(input);
	let output = "";
	for await (const chunk of child.stdout.setEncoding("utf8")) {
		output += chunk;
		const lines = output.split("\n").slice(0, -1);
		if (lines.length >= count) return lines.map((line) => JSON.parse(line));
	}
	assert.fail(`the server stopped after ${JSON.stringify(output)}`);
}

describe("validation", () => {
	test("remoteUrlHost returns the host of supported URLs", () => {
		assert.deepEqual(
			[
				"https://GitHub.com/a/b.git",
				"https://github.com:443/a/b",
				"ssh://git@server/a/b",
				"ssh://git@server:22/a/b",
				"ssh://server:2222/a/b",
				"forgejo@server:brong/repo.git",
			].map(gitMcp.remoteUrlHost),
			["github.com", "github.com", "server", "server", "server:2222", "server"],
		);
	});

	test("remoteUrlHost rejects unsupported or ambiguous URLs", () => {
		const urls = [
			"http://github.com/a",
			"file:///etc",
			"/local/path",
			"ext::sh -c id",
			"git://github.com/a",
			"https://user@github.com/a",
			"https://github.com:8443/a",
			"https://github.com\\@evil.com/a",
			"https://github.com/a?b",
			"https://github.com/a#b",
			"https://github.com/a b",
			"https://github.com/a\n",
			"https://github.com/a\x7f",
			"ssh://-oProxyCommand=id/a",
			"ssh://git@server:022/a",
			"ssh://git@server:0/a",
			"ssh://git@server:65536/a",
			"-git@server:a",
			"git@-server:a",
			"git@server::a",
			"git@server://a",
			"server:a",
		];
		assert.deepEqual(urls.filter((url) => gitMcp.remoteUrlHost(url) !== null), []);
	});

	test("parseAllowedHost normalizes the host case", () => {
		assert.equal(gitMcp.parseAllowedHost("Server:2222"), "server:2222");
	});

	for (const host of ["", "-a", "a/b", "a:22", "a:0", "a:022", "a:65536", "a:", "u@a"]) {
		test(`parseAllowedHost rejects ${JSON.stringify(host)}`, () => {
			assert.throws(() => gitMcp.parseAllowedHost(host), /--allow-fetch-host must be/);
		});
	}

	test("parsePushPrefix accepts a supported URL prefix", () => {
		assert.equal(gitMcp.parsePushPrefix("git@github.com:me/"), "git@github.com:me/");
	});

	for (const prefix of ["", "git@github.com:me", "http://github.com/me/", "/srv/", "git@github.com:"]) {
		test(`parsePushPrefix rejects ${JSON.stringify(prefix)}`, () => {
			assert.throws(() => gitMcp.parsePushPrefix(prefix), /--allow-push must be/);
		});
	}

	test("isValidRemoteName accepts plain names only", () => {
		const names = ["origin", "a.b-c_1", "", ".", "..", "a..b", "a.lock", "-a", "a/b", "a b", "a".repeat(65)];
		assert.deepEqual(names.filter(gitMcp.isValidRemoteName), ["origin", "a.b-c_1"]);
	});

	test("isValidBranch applies the Git ref rules and rejects HEAD and options", () => {
		const branches = ["main", "t3/fix-é", "@", "HEAD", "-f", "", "/a", "a/", "a//b", ".a", "a/.b", "a.lock", "a.lock/b"]
			.concat([
				"a..b",
				"a.",
				"a@{b",
				"a b",
				"a~b",
				"a^b",
				"a:b",
				"a?b",
				"a*b",
				"a[b",
				"a\\b",
				"a\x01b",
				"a\x7fb",
				"a\ufffdb",
			]);
		assert.deepEqual(branches.filter(gitMcp.isValidBranch), ["main", "t3/fix-é", "@"]);
	});

	test("parseFetchArguments ignores toolSummary", () => {
		assert.deepEqual(gitMcp.parseFetchArguments({ cwd: "/ws/a", remote: "origin", toolSummary: "Fetching" }), {
			cwd: "/ws/a",
			remote: "origin",
		});
	});

	test("parsePushArguments fills the option defaults", () => {
		assert.deepEqual(gitMcp.parsePushArguments({ cwd: "/ws/a", branch: "b", commit: A }), {
			cwd: "/ws/a",
			branch: "b",
			commit: A,
			allRemotes: false,
			forceWithLease: false,
		});
	});

	for (
		const [args, error] of [
			[undefined, /arguments must be an object/],
			[[], /arguments must be an object/],
			[{ branch: "a" }, /missing argument: cwd/],
			[{ cwd: "/a" }, /missing argument: branch/],
			[{ cwd: "a", branch: "a" }, /cwd must be an absolute path/],
			[{ cwd: "/a", branch: "a", force: true }, /unknown argument: force/],
			[{ cwd: "/a", branch: "a", constructor: "x" }, /unknown argument: constructor/],
			[{ cwd: "/a", branch: 1 }, /branch must be a string/],
			[{ cwd: "/a", branch: "a", allRemotes: "yes" }, /allRemotes must be a boolean/],
			[{ cwd: "/a", branch: "a", commit: "abc123" }, /commit must be a full 40-character/],
			[{ cwd: "/a", branch: "a", commit: ZERO }, /commit must be a full 40-character/],
			[{ cwd: "/a", branch: "a", remote: "o", allRemotes: true }, /mutually exclusive/],
			[{ cwd: "/a", branch: "main", forceWithLease: true }, /not allowed on main/],
			[{ cwd: "/a", branch: "master", forceWithLease: true }, /not allowed on master/],
			[{ cwd: "/a", branch: "trunk", forceWithLease: true }, /not allowed on trunk/],
		]
	) {
		test(`parsePushArguments rejects ${JSON.stringify(args)}`, () => {
			assert.throws(() => gitMcp.parsePushArguments(args), error);
		});
	}

	test("parseRoots returns the URIs", () => {
		assert.deepEqual(gitMcp.parseRoots({ roots: [{ uri: "file:///a", name: "a" }, { uri: "file:///b" }] }), [
			"file:///a",
			"file:///b",
		]);
	});

	for (const result of [null, {}, { roots: {} }, { roots: [null] }, { roots: [{ uri: 1 }] }]) {
		test(`parseRoots rejects ${JSON.stringify(result)}`, () => {
			assert.throws(() => gitMcp.parseRoots(result), /roots\/list returned an invalid result/);
		});
	}

	test("parseCli returns the policy", () => {
		const argv = [
			"--allow-fetch-host",
			"A.com,b:2222",
			"--allow-fetch-host",
			"c.org",
			"--allow-push",
			"git@a.com:me/,git@b.com:me/",
		];
		assert.deepEqual(gitMcp.parseCli(argv), {
			fetchHosts: new Set(["a.com", "b:2222", "c.org"]),
			pushPrefixes: ["git@a.com:me/", "git@b.com:me/"],
		});
	});

	for (
		const [argv, error] of [
			[["--allow-fetch-host"], /argument missing/],
			[["--allow-fetch-host", ""], /--allow-fetch-host must be/],
			[["--allow-fetch-host", "a.com,"], /--allow-fetch-host must be/],
			[["--allow-fetch-host", ",a.com"], /--allow-fetch-host must be/],
			[["--allow-fetch-host", "a.com,,b.com"], /--allow-fetch-host must be/],
			[["--allow-push", "git@a.com:me/,"], /--allow-push must be/],
			[["--allow-root", "/a"], /Unknown option/],
			[["--signing-key", "/k"], /Unknown option/],
			[["--user-name", "a"], /Unknown option/],
			[["--user-email", "b"], /Unknown option/],
			[["extra"], /Unexpected argument/],
		]
	) {
		test(`parseCli rejects ${JSON.stringify(argv)}`, () => {
			assert.throws(() => gitMcp.parseCli(argv), error);
		});
	}
});

describe("remotes", () => {
	test("parseRemotes groups URLs by remote and prefers push URLs", () => {
		const output =
			"core.bare\nfalse\0remote.pushdefault\norigin\0remote.a.b.url\nU1\0remote.a.b.url\nU2\0remote.c.url\nU3\0remote.c.pushurl\nU4\0";
		assert.deepEqual(gitMcp.parseRemotes(output), [
			{ name: "a.b", fetchUrls: ["U1", "U2"], pushUrls: ["U1", "U2"] },
			{ name: "c", fetchUrls: ["U3"], pushUrls: ["U4"] },
		]);
	});

	test("parseRemotes accepts explicit SHA-1 and files storage", () => {
		assert.deepEqual(gitMcp.parseRemotes("extensions.objectformat\nsha1\0extensions.refstorage\nfiles\0"), []);
	});

	for (
		const [entry, error] of [
			["include.path\n/x", /unsupported Git config: include\.path/],
			["includeif.gitdir:/x.path\n/y", /unsupported Git config: includeif/],
			["extensions.worktreeconfig\nfalse", /unsupported Git config: extensions\.worktreeconfig/],
			["extensions.objectformat", /only SHA-1/],
			["extensions.objectformat\nsha256", /only SHA-1/],
			["extensions.refstorage", /only the files ref storage/],
			["extensions.refstorage\nreftable", /only the files ref storage/],
			["remote.a/b.url\nU", /invalid remote name/],
			["remote...fetch\nx", /invalid remote name/],
			["remote.a.url", /empty url/],
			["remote.a.pushurl\n", /empty pushurl/],
		]
	) {
		test(`parseRemotes rejects ${JSON.stringify(entry)}`, () => {
			assert.throws(() => gitMcp.parseRemotes(`${entry}\0`), error);
		});
	}

	test("isAllowedPushUrl requires an allowed prefix and one repository segment", () => {
		const urls = [
			"git@h:me/repo.git",
			"git@h:me/.dotfiles",
			"git@h:you/repo",
			"git@h:me/a/b",
			"git@h:me/",
			"git@h:me/.",
			"git@h:me/..",
		]
			.concat(["git@h:me/a%2fb", "git@H:me/repo"]);
		assert.deepEqual(urls.filter((url) => gitMcp.isAllowedPushUrl(url, ["git@h:me/"])), [
			"git@h:me/repo.git",
			"git@h:me/.dotfiles",
		]);
	});

	test("selectFetchTargets selects all allowed remotes that have one URL", () => {
		const remotes = [
			{ name: "a", fetchUrls: ["https://ok.com/a"], pushUrls: [] },
			{ name: "b", fetchUrls: ["https://evil.com/a"], pushUrls: [] },
			{ name: "c", fetchUrls: ["https://ok.com/c", "https://ok.com/d"], pushUrls: [] },
			{ name: "d", fetchUrls: ["git@ok.com:d"], pushUrls: [] },
		];
		assert.deepEqual(gitMcp.selectFetchTargets(remotes, {}, new Set(["ok.com"])), [
			{ name: "a", url: "https://ok.com/a" },
			{ name: "d", url: "git@ok.com:d" },
		]);
	});

	test("selectFetchTargets matches an SSH port exactly", () => {
		const remotes = [
			{ name: "a", fetchUrls: ["ssh://git@h/a"], pushUrls: [] },
			{ name: "b", fetchUrls: ["ssh://git@h:2222/a"], pushUrls: [] },
		];
		assert.deepEqual(gitMcp.selectFetchTargets(remotes, {}, new Set(["h:2222"])), [{
			name: "b",
			url: "ssh://git@h:2222/a",
		}]);
	});

	test("selectFetchTargets requires a remote for a branch in several remotes", () => {
		const remotes = [
			{ name: "a", fetchUrls: ["https://ok.com/a"], pushUrls: [] },
			{ name: "b", fetchUrls: ["https://ok.com/b"], pushUrls: [] },
		];
		assert.throws(
			() => gitMcp.selectFetchTargets(remotes, { branch: "x" }, new Set(["ok.com"])),
			/explicit remote, one of: a, b/,
		);
	});

	test("selectFetchTargets explains why no remote is allowed", () => {
		const remotes = [{ name: "a", fetchUrls: ["https://evil.com/a"], pushUrls: [] }];
		assert.throws(
			() => gitMcp.selectFetchTargets(remotes, {}, new Set()),
			/no allowed remote; remote a fetches from evil\.com/,
		);
	});

	test("selectFetchTargets rejects an explicit remote with several URLs", () => {
		const remotes = [{ name: "a", fetchUrls: ["https://ok.com/a", "https://ok.com/b"], pushUrls: [] }];
		assert.throws(() => gitMcp.selectFetchTargets(remotes, { remote: "a" }, new Set(["ok.com"])), /has 2 fetch URLs/);
	});

	test("selectPushTargets selects the only allowed remote", () => {
		const remotes = [
			{ name: "a", fetchUrls: [], pushUrls: ["git@h:you/a"] },
			{ name: "b", fetchUrls: [], pushUrls: ["git@h:me/a"] },
		];
		assert.deepEqual(gitMcp.selectPushTargets(remotes, { allRemotes: false }, ["git@h:me/"]), [{
			name: "b",
			url: "git@h:me/a",
		}]);
	});

	test("selectPushTargets requires a choice between several allowed remotes", () => {
		const remotes = [
			{ name: "a", fetchUrls: [], pushUrls: ["git@h:me/a"] },
			{ name: "b", fetchUrls: [], pushUrls: ["git@h:me/b"] },
		];
		assert.throws(
			() => gitMcp.selectPushTargets(remotes, { allRemotes: false }, ["git@h:me/"]),
			/one of: a, b/,
		);
	});

	test("selectPushTargets selects every allowed remote for allRemotes", () => {
		const remotes = [
			{ name: "a", fetchUrls: [], pushUrls: ["git@h:me/a"] },
			{ name: "b", fetchUrls: [], pushUrls: ["git@h:me/b"] },
		];
		assert.deepEqual(gitMcp.selectPushTargets(remotes, { allRemotes: true }, ["git@h:me/"]), [
			{ name: "a", url: "git@h:me/a" },
			{ name: "b", url: "git@h:me/b" },
		]);
	});

	test("selectPushTargets rejects an unknown remote", () => {
		assert.throws(() => gitMcp.selectPushTargets([], { remote: "a" }, []), /no such remote: a/);
	});
});

describe("ref formats", () => {
	test("parsePackedRefs skips headers and peeled lines", () => {
		const text = `# pack-refs with: peeled fully-peeled sorted \n${A} refs/heads/a\n${B} refs/tags/t\n^${C}\n`;
		assert.deepEqual(gitMcp.parsePackedRefs(text), new Map([["refs/heads/a", A], ["refs/tags/t", B]]));
	});

	test("parsePackedRefs rejects a malformed line", () => {
		assert.throws(() => gitMcp.parsePackedRefs("abc refs/heads/a\n"), /malformed packed-refs/);
	});

	test("prunePackedRefs removes a ref with its peeled line", () => {
		const text = `# pack-refs with: sorted\n${A} refs/remotes/o/a\n^${B}\n${C} refs/remotes/o/b\n^${B}\n`;
		assert.equal(
			gitMcp.prunePackedRefs(text, new Set(["refs/remotes/o/a"])),
			`# pack-refs with: sorted\n${C} refs/remotes/o/b\n^${B}\n`,
		);
	});

	test("prunePackedRefs returns null when no entry is pruned", () => {
		assert.equal(gitMcp.prunePackedRefs(`${A} refs/remotes/o/a\n`, new Set(["refs/remotes/o/b"])), null);
	});

	test("parseLooseRef accepts only one commit ID", () => {
		assert.deepEqual([`${A}\n`, A, "ref: refs/heads/a\n", "", `${A}\n${B}\n`].map(gitMcp.parseLooseRef), [
			A,
			A,
			null,
			null,
			null,
		]);
	});

	test("selectSeedRefs keeps only usable direct refs", () => {
		const refs = new Map([
			["refs/heads/a", A],
			["refs/heads/symbolic", null],
			["refs/heads/zero", ZERO],
			["refs/heads/bad name", A],
			["refs/remotes/o/HEAD", A],
			["refs/remotes/o/x/HEAD", B],
		]);
		assert.deepEqual(gitMcp.selectSeedRefs(refs), new Map([["refs/heads/a", A], ["refs/remotes/o/x/HEAD", B]]));
	});

	test("formatPackedRefs sorts refs by their UTF-8 bytes", () => {
		const refs = new Map([["refs/heads/\u{1f600}", A], ["refs/heads/\uff5e", B], ["refs/heads/a", C]]);
		assert.equal(
			gitMcp.formatPackedRefs(refs),
			`# pack-refs with: sorted\n${C} refs/heads/a\n${B} refs/heads/\uff5e\n${A} refs/heads/\u{1f600}\n`,
		);
	});

	test("diffRemoteRefs reports the changes of one remote without HEAD", () => {
		const before = new Map([
			["refs/remotes/o/same", A],
			["refs/remotes/o/moved", A],
			["refs/remotes/o/gone", A],
			["refs/remotes/p/gone", A],
		]);
		const after = new Map([
			["refs/remotes/o/same", A],
			["refs/remotes/o/moved", B],
			["refs/remotes/o/new", C],
			["refs/remotes/o/HEAD", C],
		]);
		assert.deepEqual(gitMcp.diffRemoteRefs(before, after, "o"), {
			updated: [
				{ ref: "refs/remotes/o/moved", oid: B, previous: A },
				{ ref: "refs/remotes/o/new", oid: C, previous: null },
			],
			pruned: ["refs/remotes/o/gone"],
		});
	});

	test("diffRemoteRefs rejects an updated ref with an invalid name", () => {
		assert.throws(() => gitMcp.diffRemoteRefs(new Map(), new Map([["refs/remotes/o/../../x", A]]), "o"), /invalid ref/);
	});

	test("diffRemoteRefs rejects an updated symref", () => {
		assert.throws(() => gitMcp.diffRemoteRefs(new Map(), new Map([["refs/remotes/o/x", null]]), "o"), /invalid ref/);
	});

	test("leaseOption expects the last fetched commit", () => {
		assert.equal(
			gitMcp.leaseOption(new Map([["refs/remotes/o/x", A]]), "o", "x"),
			`--force-with-lease=refs/heads/x:${A}`,
		);
	});

	test("leaseOption expects no remote branch when none was fetched", () => {
		assert.equal(gitMcp.leaseOption(new Map(), "o", "x"), "--force-with-lease=refs/heads/x:");
	});

	test("leaseOption rejects a malformed tracking ref", () => {
		assert.throws(
			() => gitMcp.leaseOption(new Map([["refs/remotes/o/x", null]]), "o", "x"),
			/does not contain a commit ID/,
		);
	});

	test("signingRevsets escapes the email", () => {
		assert.match(gitMcp.signingRevsets(A, "a\"\\b").unsigned, /author_email\(exact-i:"a\\"\\\\b"\) & mutable\(\)/);
	});
});

describe("repository safety", { concurrency: 8 }, () => {
	test("locateRepo finds the repository of a subdirectory", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		mkdirSync(join(repo, "a/b"), { recursive: true });
		assert.deepEqual(await gitMcp.locateRepo(join(repo, "a/b")), {
			root: repo,
			gitDir: join(repo, ".git"),
		});
	});

	for (const option of ["--relative-paths", "--no-relative-paths"]) {
		test(`locateRepo resolves a worktree created with ${option}`, async (t) => {
			const root = sandbox(t);
			const repo = initRepo(root);
			commit(repo, "one");
			git(repo, "worktree", "add", "--quiet", option, join(root, "linked"));
			assert.deepEqual(await gitMcp.locateRepo(join(root, "linked")), {
				root: repo,
				gitDir: join(repo, ".git"),
			});
		});
	}

	test("locateRepo rejects a path without a repository", async () => {
		await assert.rejects(gitMcp.locateRepo("/"), /not in a Git repository/);
	});

	test("locateRepo rejects a symlinked .git", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		mkdirSync(join(root, "ws/fake"));
		symlinkSync(join(repo, ".git"), join(root, "ws/fake/.git"));
		await assert.rejects(
			gitMcp.locateRepo(join(root, "ws/fake")),
			/must be a directory or a regular file/,
		);
	});

	test("locateRepo rejects a repository path with a colon", async (t) => {
		const root = sandbox(t);
		mkdirSync(join(root, "ws/a:b/.git"), { recursive: true });
		await assert.rejects(gitMcp.locateRepo(join(root, "ws/a:b")), /must not contain ":"/);
	});

	test("locateRepo rejects a pointer that the repository does not point back to", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		commit(repo, "one");
		git(repo, "worktree", "add", "--quiet", join(root, "linked"));
		mkdirSync(join(root, "forged"));
		writeFileSync(join(root, "forged/.git"), readFileSync(join(root, "linked/.git")));
		await assert.rejects(gitMcp.locateRepo(join(root, "forged")), /do not point to each other/);
	});

	test("locateRepo rejects a worktree directory that is not in .git/worktrees", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		mkdirSync(join(root, "gitdir"));
		mkdirSync(join(root, "linked"));
		writeFileSync(join(root, "gitdir/commondir"), `${repo}/.git\n`);
		writeFileSync(join(root, "gitdir/gitdir"), `${root}/linked/.git\n`);
		writeFileSync(join(root, "linked/.git"), `gitdir: ${root}/gitdir\n`);
		await assert.rejects(gitMcp.locateRepo(join(root, "linked")), /not a linked worktree/);
	});

	test("locateRepo rejects a submodule", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		mkdirSync(join(repo, ".git/modules/sub"), { recursive: true });
		mkdirSync(join(repo, "sub"));
		writeFileSync(join(repo, "sub/.git"), "gitdir: ../.git/modules/sub\n");
		await assert.rejects(gitMcp.locateRepo(join(repo, "sub")), /ENOENT.*commondir/);
	});

	test("locateSessionRepos finds the repositories that contain a subdirectory, a .git directory, or a worktree", async (t) => {
		const root = sandbox(t);
		const [a, b, c] = ["a b", "b", "c"].map((name) => initRepo(root, name));
		mkdirSync(join(a, "sub"));
		commit(c, "one");
		git(c, "worktree", "add", "--quiet", join(root, "linked"));
		const uris = [join(a, "sub"), join(b, ".git"), join(root, "linked")].map((path) => pathToFileURL(path).href);
		assert.deepEqual(await gitMcp.locateSessionRepos(uris), new Set([a, b, c]));
	});

	test("locateSessionRepos ignores roots without a repository", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const uris = ["https://example.com/a", "not a URI", `file://${root}/missing`, "file:///", `file://${repo}`];
		assert.deepEqual(await gitMcp.locateSessionRepos(uris), new Set([repo]));
	});

	test("locateSessionRepos does not search below a root", async (t) => {
		const root = sandbox(t);
		const outer = initRepo(root);
		initRepo(root, "repo/nested");
		assert.deepEqual(await gitMcp.locateSessionRepos([`file://${outer}`]), new Set([outer]));
	});

	test("locateSessionRepos explains why no root is in a repository", async () => {
		await assert.rejects(gitMcp.locateSessionRepos(["file:///"]), {
			message: "no MCP root is in a supported Git repository; not in a Git repository: /",
		});
	});

	test("locateSessionRepos rejects an empty list", async () => {
		await assert.rejects(gitMcp.locateSessionRepos([]), /no MCP root is in a supported Git repository/);
	});

	test("assertSafeRepo returns false for a plain Git repository", async (t) => {
		const repo = initRepo(sandbox(t));
		assert.equal(await gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }), false);
	});

	test("assertSafeRepo returns true for a colocated jj repository", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		jj(root, repo, "git", "init", "--colocate");
		assert.equal(await gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }), true);
	});

	test("assertSafeRepo rejects a symlink in .git", async (t) => {
		const repo = initRepo(sandbox(t));
		symlinkSync("/etc", join(repo, ".git/refs/heads/x"));
		await assert.rejects(
			gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }),
			/not a regular file or directory/,
		);
	});

	test("assertSafeRepo rejects a FIFO in .git", async (t) => {
		const repo = initRepo(sandbox(t));
		execFileSync("mkfifo", [join(repo, ".git/pipe")]);
		await assert.rejects(
			gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }),
			/not a regular file or directory/,
		);
	});

	test("assertSafeRepo rejects directories below the depth limit", async (t) => {
		const repo = initRepo(sandbox(t));
		mkdirSync(join(repo, ".git", "d/".repeat(65)), { recursive: true });
		await assert.rejects(gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }), /directory is too deep/);
	});

	test("assertSafeRepo skips loose-object fanout buckets", async (t) => {
		const repo = initRepo(sandbox(t));
		mkdirSync(join(repo, ".git/objects/ab"), { recursive: true });
		symlinkSync("/etc/passwd", join(repo, ".git/objects/ab/0123456789abcdef0123456789abcdef012345"));
		assert.equal(await gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }), false);
	});

	test("assertSafeRepo rejects a symlinked loose-object fanout bucket", async (t) => {
		const repo = initRepo(sandbox(t));
		symlinkSync("/etc", join(repo, ".git/objects/ab"));
		await assert.rejects(
			gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }),
			/not a regular file or directory/,
		);
	});

	test("assertSafeRepo rejects a symlink in .git/objects/pack", async (t) => {
		const repo = initRepo(sandbox(t));
		symlinkSync("/etc/passwd", join(repo, ".git/objects/pack/bad.idx"));
		await assert.rejects(
			gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }),
			/not a regular file or directory/,
		);
	});

	for (
		const path of ["commondir", "gitdir", "objects/info/alternates", "config.worktree", "worktrees/a/config.worktree"]
	) {
		test(`assertSafeRepo rejects .git/${path}`, async (t) => {
			const repo = initRepo(sandbox(t));
			mkdirSync(join(repo, ".git/worktrees/a"), { recursive: true });
			writeFileSync(join(repo, ".git", path), "");
			await assert.rejects(
				gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }),
				/unsupported repository file/,
			);
		});
	}

	for (
		const [path, content, error] of [
			["repo/config.toml", "", /unsupported repository file/],
			["workspace-config.toml", "", /unsupported repository file/],
			["repo/config-id", "../x", /malformed jj config ID/],
			["workspace-config-id", "abc\n", /malformed jj config ID/],
			["repo/store/type", "simple", /not colocated/],
			["repo/store/git_target", "git", /not colocated/],
		]
	) {
		test(`assertSafeRepo rejects .jj/${path} with content ${JSON.stringify(content)}`, async (t) => {
			const root = sandbox(t);
			const repo = initRepo(root);
			jj(root, repo, "git", "init", "--colocate");
			writeFileSync(join(repo, ".jj", path), content);
			await assert.rejects(gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }), error);
		});
	}

	test("assertSafeRepo rejects a symlinked .jj", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		symlinkSync(join(root, "tmp"), join(repo, ".jj"));
		await assert.rejects(gitMcp.assertSafeRepo({ root: repo, gitDir: join(repo, ".git") }), /not a directory/);
	});

	test("readRemotes does not follow config includes", async (t) => {
		const repo = initRepo(sandbox(t));
		git(repo, "config", "include.path", "/etc/passwd");
		await assert.rejects(gitMcp.readRemotes(join(repo, ".git")), /unsupported Git config: include\.path/);
	});

	test("readRemotes reports a config that Git cannot parse", async (t) => {
		const repo = initRepo(sandbox(t));
		writeFileSync(join(repo, ".git/config"), "[broken\n");
		await assert.rejects(gitMcp.readRemotes(join(repo, ".git")), /git failed \(exit 128\): fatal: bad config line 1/);
	});

	test("readUntrustedFile rejects a file over the limit", async (t) => {
		const path = join(sandbox(t), "file");
		writeFileSync(path, "12345");
		await assert.rejects(gitMcp.readUntrustedFile(path, 4), /larger than 4 bytes/);
	});

	test("readUntrustedFile rejects a symlink", async (t) => {
		const path = join(sandbox(t), "file");
		symlinkSync("/etc/passwd", path);
		await assert.rejects(gitMcp.readUntrustedFile(path, 4096), { code: "ELOOP" });
	});

	test("readUntrustedFile rejects a FIFO without blocking", async (t) => {
		const path = join(sandbox(t), "pipe");
		execFileSync("mkfifo", [path]);
		await assert.rejects(gitMcp.readUntrustedFile(path, 4096), /not a regular file/);
	});
});

describe("installation", { concurrency: 8 }, () => {
	test("installObjects copies loose objects and leaves no temporary files", async (t) => {
		const root = sandbox(t);
		const hash = "1".repeat(38);
		mkdirSync(join(root, "from/ab"), { recursive: true });
		mkdirSync(join(root, "to"));
		writeFileSync(join(root, "from/ab", hash), "object");
		await gitMcp.installObjects(join(root, "from"), join(root, "to"));
		assert.deepEqual(readdirSync(join(root, "to/ab")), [hash]);
		assert.equal(readFileSync(join(root, "to/ab", hash), "utf8"), "object");
	});

	test("installObjects keeps an existing loose object", async (t) => {
		const root = sandbox(t);
		const path = `ab/${"1".repeat(38)}`;
		mkdirSync(join(root, "from/ab"), { recursive: true });
		mkdirSync(join(root, "to/ab"), { recursive: true });
		writeFileSync(join(root, "from", path), "new");
		writeFileSync(join(root, "to", path), "old");
		await gitMcp.installObjects(join(root, "from"), join(root, "to"));
		assert.equal(readFileSync(join(root, "to", path), "utf8"), "old");
		assert.equal(readdirSync(join(root, "to/ab")).length, 1);
	});

	test("installObjects copies pack pairs and skips other files", async (t) => {
		const root = sandbox(t);
		mkdirSync(join(root, "from/pack"), { recursive: true });
		mkdirSync(join(root, "to"));
		for (const name of [`pack-${A}.pack`, `pack-${A}.idx`, `pack-${A}.keep`, "other"]) {
			writeFileSync(join(root, "from/pack", name), name);
		}
		await gitMcp.installObjects(join(root, "from"), join(root, "to"));
		assert.deepEqual(readdirSync(join(root, "to/pack")).sort(), [`pack-${A}.idx`, `pack-${A}.pack`]);
	});

	test("installObjects does not publish the index when the pack is missing", async (t) => {
		const root = sandbox(t);
		mkdirSync(join(root, "from/pack"), { recursive: true });
		mkdirSync(join(root, "to"));
		writeFileSync(join(root, "from/pack", `pack-${A}.idx`), "");
		await assert.rejects(gitMcp.installObjects(join(root, "from"), join(root, "to")), { code: "ENOENT" });
		assert.deepEqual(readdirSync(join(root, "to/pack")), []);
	});

	test("installObjects removes the pack when the index is missing", async (t) => {
		const root = sandbox(t);
		mkdirSync(join(root, "from/pack"), { recursive: true });
		mkdirSync(join(root, "to"));
		writeFileSync(join(root, "from/pack", `pack-${A}.pack`), "");
		await assert.rejects(gitMcp.installObjects(join(root, "from"), join(root, "to")), { code: "ENOENT" });
		assert.deepEqual(readdirSync(join(root, "to/pack")), []);
	});

	test("readRefs prefers loose refs, including symrefs, over packed refs", async (t) => {
		const gitDir = sandbox(t);
		mkdirSync(join(gitDir, "refs/heads/x"), { recursive: true });
		writeFileSync(
			join(gitDir, "packed-refs"),
			`${A} refs/heads/packed\n${A} refs/heads/x/both\n${A} refs/heads/x/symbolic\n`,
		);
		writeFileSync(join(gitDir, "refs/heads/x/both"), `${B}\n`);
		writeFileSync(join(gitDir, "refs/heads/x/symbolic"), "ref: refs/heads/packed\n");
		assert.deepEqual(
			await gitMcp.readRefs(gitDir),
			new Map([["refs/heads/packed", A], ["refs/heads/x/both", B], ["refs/heads/x/symbolic", null]]),
		);
	});

	test("writeLooseRef replaces an empty directory", async (t) => {
		const gitDir = sandbox(t);
		mkdirSync(join(gitDir, "refs/remotes/o/x"), { recursive: true });
		await gitMcp.writeLooseRef(gitDir, "refs/remotes/o/x", A);
		assert.equal(readFileSync(join(gitDir, "refs/remotes/o/x"), "utf8"), `${A}\n`);
		assert.deepEqual(readdirSync(join(gitDir, "refs/remotes/o")), ["x"]);
	});

	test("writeLooseRef respects a lock that another process holds", async (t) => {
		const gitDir = sandbox(t);
		mkdirSync(join(gitDir, "refs/remotes/o"), { recursive: true });
		writeFileSync(join(gitDir, "refs/remotes/o/x"), `${A}\n`);
		writeFileSync(join(gitDir, "refs/remotes/o/x.lock"), "theirs");
		await assert.rejects(gitMcp.writeLooseRef(gitDir, "refs/remotes/o/x", B), { code: "EEXIST" });
		assert.equal(readFileSync(join(gitDir, "refs/remotes/o/x"), "utf8"), `${A}\n`);
		assert.equal(readFileSync(join(gitDir, "refs/remotes/o/x.lock"), "utf8"), "theirs");
	});

	test("pruneRemoteRefs deletes loose, packed, and reflog data", async (t) => {
		const gitDir = sandbox(t);
		mkdirSync(join(gitDir, "refs/remotes/o/a"), { recursive: true });
		mkdirSync(join(gitDir, "logs/refs/remotes/o/a"), { recursive: true });
		writeFileSync(join(gitDir, "refs/remotes/o/HEAD"), "ref: refs/remotes/o/main\n");
		writeFileSync(join(gitDir, "refs/remotes/o/a/b"), `${B}\n`);
		writeFileSync(join(gitDir, "logs/refs/remotes/o/a/b"), "log\n");
		writeFileSync(join(gitDir, "packed-refs"), `${A} refs/remotes/o/a/b\n${A} refs/remotes/o/main\n`);
		await gitMcp.pruneRemoteRefs(gitDir, "o", ["refs/remotes/o/a/b"]);
		assert.deepEqual(readdirSync(join(gitDir, "refs/remotes/o")), ["HEAD"]);
		assert.deepEqual(readdirSync(join(gitDir, "logs/refs/remotes/o")), []);
		assert.equal(readFileSync(join(gitDir, "packed-refs"), "utf8"), `${A} refs/remotes/o/main\n`);
	});

	test("pruneRemoteRefs changes nothing while packed-refs is locked", async (t) => {
		const gitDir = sandbox(t);
		mkdirSync(join(gitDir, "refs/remotes/o"), { recursive: true });
		writeFileSync(join(gitDir, "refs/remotes/o/a"), `${B}\n`);
		writeFileSync(join(gitDir, "packed-refs"), `${A} refs/remotes/o/a\n`);
		writeFileSync(join(gitDir, "packed-refs.lock"), "");
		await assert.rejects(gitMcp.pruneRemoteRefs(gitDir, "o", ["refs/remotes/o/a"]), { code: "EEXIST" });
		assert.equal(readFileSync(join(gitDir, "refs/remotes/o/a"), "utf8"), `${B}\n`);
		assert.equal(readFileSync(join(gitDir, "packed-refs"), "utf8"), `${A} refs/remotes/o/a\n`);
	});
});

describe("processes", { concurrency: 8 }, () => {
	test("run returns stdout", async () => {
		const output = await gitMcp.run("/bin/cat", [], { cwd: "/", env: {}, timeoutMs: 10_000, input: "hello" });
		assert.equal(output.toString(), "hello");
	});

	test("run reports the exit status and stderr", async () => {
		const result = gitMcp.run("/bin/sh", ["-c", "echo reason >&2; exit 3"], { cwd: "/", env: {}, timeoutMs: 10_000 });
		await assert.rejects(result, { message: "sh failed (exit 3): reason" });
	});

	test("run reports a missing program", async () => {
		await assert.rejects(gitMcp.run("/nonexistent", [], { cwd: "/", env: {}, timeoutMs: 10_000 }), { code: "ENOENT" });
	});

	test("run kills the process group after the timeout", async (t) => {
		const fifo = join(sandbox(t), "fifo");
		execFileSync("mkfifo", [fifo]);
		// The reader reaches the end of the FIFO only when the background process is dead.
		const readerExit = once(spawn("/bin/cat", [fifo]), "exit");
		const result = gitMcp.run("/bin/sh", ["-c", `sleep 60 > '${fifo}' & wait`], { cwd: "/", env: {}, timeoutMs: 200 });
		await assert.rejects(result, { message: "sh timed out after 0.2 seconds" });
		assert.deepEqual(await readerExit, [0, null]);
	});

	test("run stops a program that writes too much", async () => {
		const result = gitMcp.run("/bin/cat", ["/dev/zero"], { cwd: "/", env: {}, timeoutMs: 10_000 });
		await assert.rejects(result, /cat wrote more than 4194304 bytes/);
	});
});

describe("fetch", { concurrency: 8 }, () => {
	test("updates and prunes tracking refs but leaves the checkout as it is", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const first = commit(repo, "one");
		git(repo, "push", "--quiet", bare, "main", "main:old");
		git(repo, "update-ref", "refs/remotes/origin/main", first);
		git(repo, "update-ref", "refs/remotes/origin/old", first);
		git(repo, "symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/main");
		git(repo, "pack-refs", "--all");
		git(root, "clone", "--quiet", bare, "other");
		const second = commit(join(root, "other"), "two");
		git(join(root, "other"), "push", "--quiet", "origin", "main", "main:old/child", ":old");

		const result = await startServer(t, root).call("fetch", { cwd: repo, toolSummary: "Fetching" });

		assert.deepEqual(result, {
			text: `origin: pruned refs/remotes/origin/old
updated refs/remotes/origin/main ${first} -> ${second}
updated refs/remotes/origin/old/child (new) -> ${second}`,
			isError: false,
		});
		assert.equal(
			git(repo, "for-each-ref", "--format=%(refname) %(objectname)"),
			`refs/heads/main ${first}
refs/remotes/origin/HEAD ${second}
refs/remotes/origin/main ${second}
refs/remotes/origin/old/child ${second}`,
		);
		assert.equal(git(repo, "status", "--porcelain"), "");
		assert.equal(git(repo, "fsck", "--strict"), "");
		assert.deepEqual(readdirSync(join(root, "tmp")), []);
	});

	test("installs a pack for a large fetch", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		git(root, "clone", "--quiet", bare, "other");
		for (let i = 0; i < 101; i++) writeFileSync(join(root, "other", `file${i}`), `${i}`);
		git(join(root, "other"), "add", ".");
		const head = commit(join(root, "other"), "many files");
		git(join(root, "other"), "push", "--quiet", "origin", "HEAD:main");

		const result = await startServer(t, root).call("fetch", { cwd: repo });

		assert.deepEqual(result, { text: `origin: updated refs/remotes/origin/main (new) -> ${head}`, isError: false });
		assert.equal(readdirSync(join(repo, ".git/objects/pack")).length, 2);
		assert.equal(git(repo, "ls-tree", "--name-only", "origin/main").split("\n").length, 101);
	});

	test("fetches one branch without pruning", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const head = commit(repo, "one");
		git(repo, "push", "--quiet", bare, "main", "main:x");
		git(repo, "update-ref", "refs/remotes/origin/deleted", head);

		const result = await startServer(t, root).call("fetch", { cwd: repo, branch: "x" });

		assert.deepEqual(result, { text: `origin: updated refs/remotes/origin/x (new) -> ${head}`, isError: false });
		assert.equal(
			git(repo, "for-each-ref", "--format=%(refname)", "refs/remotes"),
			"refs/remotes/origin/deleted\nrefs/remotes/origin/x",
		);
	});

	test("reports a failed remote and still fetches the others", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		rmSync(addRemote(root, repo, "a"), { recursive: true });
		const bare = addRemote(root, repo, "b");
		const head = commit(repo, "one");
		git(repo, "push", "--quiet", bare, "main");

		const result = await startServer(t, root).call("fetch", { cwd: repo });

		assert.equal(result.isError, true);
		assert.match(result.text, /^a: fetch failed: git failed \(exit 128\): .*does not appear to be a git repository/);
		assert.match(result.text, new RegExp(`^b: updated refs/remotes/b/main \\(new\\) -> ${head}$`, "m"));
	});

	test("runs SSH with the locked options and a clean environment", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");

		const server = startServer(t, root, {
			env: { SECRET: "x", GIT_SSH_COMMAND: "/bin/false", GIT_DIR: "/x", JJ_CONFIG: "/x" },
		});
		const result = await server.call("fetch", { cwd: repo });

		assert.deepEqual(result, { text: "origin: up to date", isError: false });
		assert.match(
			readFileSync(join(root, "ssh.log"), "utf8"),
			/^-o BatchMode=yes -o StrictHostKeyChecking=yes -o ClearAllForwardings=yes -o ForwardAgent=no -o ForwardX11=no -o PermitLocalCommand=no -o ControlMaster=no -o ControlPath=none /,
		);
		assert.doesNotMatch(
			readFileSync(join(root, "ssh.env"), "utf8"),
			/^(SECRET|GIT_SSH_COMMAND|GIT_DIR|JJ_CONFIG|TMPDIR)=/m,
		);
	});
});

describe("push", { concurrency: 8 }, () => {
	test("pushes a plain Git branch as it is and updates the tracking ref", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const head = commit(repo, "one");

		const result = await startServer(t, root, { env: signingEnv(root) }).call("push", {
			cwd: repo,
			branch: "main",
		});

		assert.deepEqual(result, { text: `origin: pushed ${head} to refs/heads/main`, isError: false });
		assert.equal(git(bare, "rev-parse", "main"), head);
		assert.equal(git(repo, "rev-parse", "origin/main"), head);
		assert.deepEqual(readdirSync(join(root, "tmp")), []);
	});

	test("pushes an explicit commit from a linked worktree", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const first = commit(repo, "one");
		commit(repo, "two");
		git(repo, "worktree", "add", "--quiet", join(root, "linked"));

		const result = await startServer(t, root).call("push", { cwd: join(root, "linked"), branch: "new", commit: first });

		assert.deepEqual(result, { text: `origin: pushed ${first} to refs/heads/new`, isError: false });
		assert.equal(git(bare, "rev-parse", "new"), first);
	});

	test("rejects a branch that does not exist", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		const result = await startServer(t, root).call("push", { cwd: repo, branch: "x" });
		assert.deepEqual(result, { text: "no such branch: x", isError: true });
	});

	test("rejects a remote that is not allowed before it connects", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		commit(repo, "one");
		git(repo, "remote", "add", "origin", "git@host:other/repo.git");
		const result = await startServer(t, root).call("push", { cwd: repo, branch: "main", remote: "origin" });
		assert.deepEqual(result, { text: "remote origin has a push URL that is not allowed", isError: true });
		assert.equal(existsSync(join(root, "ssh.log")), false);
	});

	test("does not overwrite a diverged branch without forceWithLease", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const published = commit(repo, "one");
		git(repo, "push", "--quiet", bare, "main:x");
		git(repo, "checkout", "--quiet", "--orphan", "x");
		commit(repo, "rewritten");

		const result = await startServer(t, root).call("push", { cwd: repo, branch: "x" });

		assert.equal(result.isError, true);
		assert.match(result.text, /^origin: push of [0-9a-f]{40} failed: .*\[rejected\]/s);
		assert.equal(git(bare, "rev-parse", "x"), published);
	});

	test("forceWithLease replaces a branch that matches the last fetch", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const published = commit(repo, "one");
		git(repo, "push", "--quiet", bare, "main:x");
		git(repo, "update-ref", "refs/remotes/origin/x", published);
		git(repo, "checkout", "--quiet", "--orphan", "x");
		const rewritten = commit(repo, "rewritten");

		const result = await startServer(t, root).call("push", { cwd: repo, branch: "x", forceWithLease: true });

		assert.deepEqual(result, { text: `origin: pushed ${rewritten} to refs/heads/x`, isError: false });
		assert.equal(git(bare, "rev-parse", "x"), rewritten);
	});

	test("forceWithLease keeps a branch that changed after the last fetch", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const fetched = commit(repo, "one");
		const theirs = commit(repo, "theirs");
		git(repo, "push", "--quiet", bare, "main:x");
		git(repo, "update-ref", "refs/remotes/origin/x", fetched);
		git(repo, "checkout", "--quiet", "--orphan", "x");
		commit(repo, "rewritten");

		const result = await startServer(t, root).call("push", { cwd: repo, branch: "x", forceWithLease: true });

		assert.equal(result.isError, true);
		assert.match(result.text, /stale info/);
		assert.equal(git(bare, "rev-parse", "x"), theirs);
		assert.equal(git(repo, "rev-parse", "origin/x"), fetched);
	});

	test("allRemotes reports each remote and updates only the pushed ones", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		rmSync(addRemote(root, repo, "a"), { recursive: true });
		addRemote(root, repo, "b");
		const head = commit(repo, "one");

		const result = await startServer(t, root).call("push", { cwd: repo, branch: "main", allRemotes: true });

		assert.equal(result.isError, true);
		assert.match(result.text, new RegExp(`^a: push of ${head} failed: `));
		assert.match(result.text, new RegExp(`^b: pushed ${head} to refs/heads/main$`, "m"));
		assert.equal(git(repo, "for-each-ref", "--format=%(refname)", "refs/remotes"), "refs/remotes/b/main");
	});

	test("reports a tracking ref conflict after a successful push", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const head = commit(repo, "one");
		git(repo, "update-ref", "refs/remotes/origin/x", head);
		git(repo, "pack-refs", "--all");

		const result = await startServer(t, root).call("push", { cwd: repo, branch: "x/y", commit: head });

		assert.deepEqual(result, {
			text: `origin: pushed ${head} to refs/heads/x/y
origin: the push succeeded, but the local tracking ref was not updated: refs/remotes/origin/x conflicts with refs/remotes/origin/x/y, fetch origin to prune it`,
			isError: true,
		});
		assert.equal(git(bare, "rev-parse", "x/y"), head);
	});

	test("serializes concurrent calls for one repository", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		const head = commit(repo, "one");
		const server = startServer(t, root, {
			sshPrelude: `mkdir '${root}/busy' || exit 1; sleep 0.2; rmdir '${root}/busy'`,
		});

		const results = await Promise.all(
			["a", "b", "c"].map((branch) => server.call("push", { cwd: repo, branch, commit: head })),
		);

		assert.deepEqual(results.map(({ isError }) => isError), [false, false, false]);
	});
});

describe("push with jj", { concurrency: 8 }, () => {
	test("signs the caller's unpublished commits and pushes the signed branch", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const published = commit(repo, "published");
		git(repo, "push", "--quiet", bare, "main");
		git(repo, "update-ref", "refs/remotes/origin/main", published);
		commit(repo, "theirs", { GIT_AUTHOR_EMAIL: "them@example.com" });
		const unsigned = commit(repo, "mine", { GIT_AUTHOR_EMAIL: "ME@example.com" });
		jj(root, repo, "git", "init", "--colocate");

		const result = await startServer(t, root, { env: signingEnv(root) }).call("push", {
			cwd: repo,
			branch: "main",
		});

		const signed = git(repo, "rev-parse", "main");
		assert.notEqual(signed, unsigned);
		assert.deepEqual(result, {
			text: `signed ${unsigned} as ${signed}\norigin: pushed ${signed} to refs/heads/main`,
			isError: false,
		});
		assert.equal(git(bare, "rev-parse", "main"), signed);
		assert.deepEqual([signed, `${signed}~1`, `${signed}~2`].map((revision) => isSigned(repo, revision)), [
			true,
			false,
			false,
		]);
		assert.equal(git(repo, "rev-parse", `${signed}~2`), published);
		assert.match(jj(root, repo, "status"), /The working copy has no changes/);
		assert.deepEqual(readdirSync(join(root, "tmp")), []);
	});

	test("creates a signature that Git can verify", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");

		await startServer(t, root, { env: signingEnv(root) }).call("push", { cwd: repo, branch: "main" });

		writeFileSync(join(root, "allowed"), `me@example.com ${readFileSync(join(root, "key.pub"), "utf8")}`);
		assert.equal(
			git(repo, "-c", `gpg.ssh.allowedSignersFile=${root}/allowed`, "log", "-1", "--format=%G? %GS", "origin/main"),
			"G me@example.com",
		);
	});

	test("does not rewrite a commit that is already signed", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const server = startServer(t, root, { env: signingEnv(root) });
		await server.call("push", { cwd: repo, branch: "main" });
		const signed = git(repo, "rev-parse", "main");

		const result = await server.call("push", { cwd: repo, branch: "copy", commit: signed });

		assert.deepEqual(result, { text: `origin: pushed ${signed} to refs/heads/copy`, isError: false });
	});

	test("does not sign without a jj config", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		const head = commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const result = await startServer(t, root).call("push", { cwd: repo, branch: "main" });
		assert.deepEqual(result, { text: `origin: pushed ${head} to refs/heads/main`, isError: false });
	});

	test("does not sign when signing.backend is unset or none", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		const head = commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const env = signingEnv(root, { configText: "[user]\nname = \"Me\"\nemail = \"me@example.com\"\n" });
		const result = await startServer(t, root, { env }).call("push", { cwd: repo, branch: "main" });
		assert.deepEqual(result, { text: `origin: pushed ${head} to refs/heads/main`, isError: false });
	});

	test("fails push when signing.backend is unsupported", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const env = signingEnv(root, {
			configText: "[user]\nname = \"Me\"\nemail = \"me@example.com\"\n[signing]\nbackend = \"gpg\"\n",
		});
		const result = await startServer(t, root, { env }).call("push", { cwd: repo, branch: "main" });
		assert.equal(result.isError, true);
		assert.match(result.text, /unsupported jj config signing\.backend: gpg/);
	});

	test("fails push when ssh signing lacks signing.key", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const env = signingEnv(root, {
			configText: "[user]\nname = \"Me\"\nemail = \"me@example.com\"\n[signing]\nbackend = \"ssh\"\n",
		});
		const result = await startServer(t, root, { env }).call("push", { cwd: repo, branch: "main" });
		assert.equal(result.isError, true);
		assert.match(result.text, /jj config signing\.key must be non-empty/);
	});

	test("uses the jj config snapshot read at startup even if removed later", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const unsigned = commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const env = signingEnv(root);
		const server = startServer(t, root, { env });
		assert.deepEqual(await server.request("ping", {}), { jsonrpc: "2.0", id: 2, result: {} });
		rmSync(join(env.XDG_CONFIG_HOME, "jj", "config.toml"));
		const result = await server.call("push", { cwd: repo, branch: "main" });
		const signed = git(repo, "rev-parse", "main");
		assert.notEqual(signed, unsigned);
		assert.deepEqual(result, {
			text: `signed ${unsigned} as ${signed}\norigin: pushed ${signed} to refs/heads/main`,
			isError: false,
		});
		assert.equal(git(bare, "rev-parse", "main"), signed);
	});

	test("resolves scoped user email and tilde symlinked signing key from jj config", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const bare = addRemote(root, repo, "origin");
		const unsigned = commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const home = join(root, "home");
		mkdirSync(join(home, ".ssh"), { recursive: true });
		const env = signingEnv(root, {
			configText: `[user]
name = "Me"

[[--scope]]
--when.repositories = [${JSON.stringify(join(root, "ws"))}]

[--scope.user]
email = "me@example.com"

[signing]
backend = "ssh"
key = "~/.ssh/commit_signing.pub"
`,
		});
		symlinkSync(join(root, "key.pub"), join(home, ".ssh", "commit_signing.pub"));

		const result = await startServer(t, root, { env: { ...env, HOME: home } }).call("push", {
			cwd: repo,
			branch: "main",
		});

		const signed = git(repo, "rev-parse", "main");
		assert.notEqual(signed, unsigned);
		assert.deepEqual(result, {
			text: `signed ${unsigned} as ${signed}\norigin: pushed ${signed} to refs/heads/main`,
			isError: false,
		});
		assert.equal(git(bare, "rev-parse", "main"), signed);
	});

	test("fails push when jj config has ssh signing without user email", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const env = signingEnv(root, {
			configText: `[user]\nname = "Me"\n[signing]\nbackend = "ssh"\nkey = ${JSON.stringify(join(root, "key.pub"))}\n`,
		});
		const result = await startServer(t, root, { env }).call("push", { cwd: repo, branch: "main" });
		assert.equal(result.isError, true);
		assert.match(result.text, /jj config user\.email must be non-empty/);
	});

	test("fails push when jj config has a TOML syntax error", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");
		const env = signingEnv(root, { configText: "[broken\n" });
		const result = await startServer(t, root, { env }).call("push", { cwd: repo, branch: "main" });
		assert.equal(result.isError, true);
		assert.match(result.text, /TOML parse error/);
	});

	test("reports the signed commit when the push fails", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		rmSync(addRemote(root, repo, "origin"), { recursive: true });
		const unsigned = commit(repo, "mine");
		jj(root, repo, "git", "init", "--colocate");

		const result = await startServer(t, root, { env: signingEnv(root) }).call("push", {
			cwd: repo,
			branch: "main",
		});

		const signed = git(repo, "rev-parse", "main");
		assert.equal(result.isError, true);
		assert.match(result.text, new RegExp(`^signed ${unsigned} as ${signed}\norigin: push of ${signed} failed: `));
	});

	test("refuses to sign more than 50 commits", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		for (let i = 0; i < 51; i++) commit(repo, `commit ${i}`);
		const head = git(repo, "rev-parse", "main");
		jj(root, repo, "git", "init", "--colocate");

		const result = await startServer(t, root, { env: signingEnv(root) }).call("push", {
			cwd: repo,
			branch: "main",
		});

		assert.deepEqual(result, { text: "refusing to sign 51 commits, the limit is 50", isError: true });
		assert.equal(git(repo, "rev-parse", "main"), head);
	});
});

describe("session roots", { concurrency: 8 }, () => {
	test("rejects fetch and push in a repository outside the MCP roots", async (t) => {
		const root = sandbox(t);
		initRepo(root);
		const other = initRepo(root, "other");
		addRemote(root, other, "origin");
		commit(other, "one");
		const server = startServer(t, root, { answerRoots: listRoots(join(root, "ws/repo")) });

		const denied = { text: `repository is not in the MCP roots: ${other}`, isError: true };
		assert.deepEqual(await server.call("fetch", { cwd: other }), denied);
		assert.deepEqual(await server.call("push", { cwd: other, branch: "main" }), denied);
		assert.equal(existsSync(join(root, "ssh.log")), false);
	});

	test("rejects a repository nested in the repository of an MCP root", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const nested = initRepo(root, "repo/nested");
		const result = await startServer(t, root, { answerRoots: listRoots(repo) }).call("fetch", { cwd: nested });
		assert.deepEqual(result, { text: `repository is not in the MCP roots: ${nested}`, isError: true });
	});

	test("requests the MCP roots again for each call", async (t) => {
		const root = sandbox(t);
		const [a, b] = ["a", "b"].map((name) => initRepo(root, name));
		addRemote(root, a, "origin");
		const answers = [listRoots(a), listRoots(b)];
		const server = startServer(t, root, { answerRoots: () => answers.shift()() });

		assert.deepEqual(await server.call("fetch", { cwd: a }), { text: "origin: up to date", isError: false });
		assert.deepEqual(await server.call("fetch", { cwd: a }), {
			text: `repository is not in the MCP roots: ${a}`,
			isError: true,
		});
	});

	test("rejects calls from a client without the roots capability", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		assert.deepEqual(await startServer(t, root, { capabilities: {} }).call("fetch", { cwd: repo }), {
			text: "the MCP client does not support roots, so no repository is allowed",
			isError: true,
		});
	});

	test("rejects a call when the client cannot list its roots", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const answerRoots = () => ({ error: { code: -32603, message: "broken" } });
		assert.deepEqual(await startServer(t, root, { answerRoots }).call("fetch", { cwd: repo }), {
			text: "roots/list failed: {\"code\":-32603,\"message\":\"broken\"}",
			isError: true,
		});
	});

	test("shutdown rejects a call that waits for the MCP roots", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const requested = Promise.withResolvers();
		const answerRoots = () => {
			requested.resolve();
			return null;
		};
		const server = startServer(t, root, { answerRoots });
		const response = server.call("fetch", { cwd: repo });
		await requested.promise;

		const exit = once(server.child, "exit");
		server.child.stdin.end();

		assert.deepEqual(await response, { text: "roots/list was interrupted by the server shutdown", isError: true });
		assert.deepEqual(await exit, [0, null]);
	});

	test("a client request fails after the timeout and ignores the late response", async () => {
		const sent = [];
		const client = gitMcp.createClient((message) => sent.push(message));
		await assert.rejects(client.request("roots/list", 10), /roots\/list timed out after 0.01 seconds/);
		client.receive({ jsonrpc: "2.0", id: 1, result: {} });
		assert.deepEqual(sent, [
			{ jsonrpc: "2.0", id: 1, method: "roots/list" },
			{ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1, reason: "timeout" } },
		]);
	});

	test("a client matches responses to requests by ID", async () => {
		const client = gitMcp.createClient(() => {});
		const results = Promise.all([client.request("roots/list", 60_000), client.request("roots/list", 60_000)]);
		client.receive({ jsonrpc: "2.0", id: 2, result: "second" });
		client.receive({ jsonrpc: "2.0", id: 1, result: "first" });
		assert.deepEqual(await results, ["first", "second"]);
	});

	test("pushes the dotfiles repository in its own session", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root, ".dotfiles");
		const bare = addRemote(root, repo, "dotfiles");
		const head = commit(repo, "one");
		const server = startServer(t, root, { answerRoots: listRoots(repo) });
		assert.deepEqual(await server.call("push", { cwd: repo, branch: "main" }), {
			text: `dotfiles: pushed ${head} to refs/heads/main`,
			isError: false,
		});
		assert.equal(git(bare, "rev-parse", "main"), head);
	});

	test("does not push the dotfiles repository from the session of another repository", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		const dotfiles = initRepo(root, ".dotfiles");
		addRemote(root, dotfiles, "dotfiles");
		commit(dotfiles, "one");
		const server = startServer(t, root, { answerRoots: listRoots(repo) });
		assert.deepEqual(await server.call("push", { cwd: dotfiles, branch: "main" }), {
			text: `repository is not in the MCP roots: ${dotfiles}`,
			isError: true,
		});
		assert.equal(existsSync(join(root, "ssh.log")), false);
	});
});

describe("MCP", { concurrency: 8 }, () => {
	test("completes the handshake and does not answer notifications", async (t) => {
		const input = `{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":"p","method":"ping"}
`;
		assert.deepEqual(await exchange(t, input, 2), [
			{
				jsonrpc: "2.0",
				id: 0,
				result: {
					protocolVersion: "2025-06-18",
					capabilities: { tools: {} },
					serverInfo: { name: "git-mcp", version: "1.0.0" },
				},
			},
			{ jsonrpc: "2.0", id: "p", result: {} },
		]);
	});

	test("offers its latest version for an unknown protocol version", async (t) => {
		const input =
			"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"initialize\",\"params\":{\"protocolVersion\":\"1999-01-01\"}}\n";
		const [response] = await exchange(t, input, 1);
		assert.equal(response.result.protocolVersion, "2025-11-25");
	});

	test("lists the fetch and push tools", async (t) => {
		const [response] = await exchange(t, "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}\n", 1);
		assert.deepEqual(
			response.result.tools.map((
				{ name, inputSchema, _meta },
			) => [name, Object.keys(inputSchema.properties), inputSchema.required, _meta]),
			[
				["fetch", ["cwd", "remote", "branch"], ["cwd"], { "antigravity/alwaysLoad": true }],
				[
					"push",
					["cwd", "branch", "commit", "remote", "allRemotes", "forceWithLease"],
					["cwd", "branch"],
					{ "antigravity/alwaysLoad": true },
				],
			],
		);
	});

	test("returns protocol errors", async (t) => {
		const input = `not json
{"id":1,"method":"ping"}
{"jsonrpc":"2.0","id":2,"method":"nope"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"nope"}}
`;
		assert.deepEqual(await exchange(t, input, 4), [
			{ jsonrpc: "2.0", id: null, error: { code: -32700, message: "invalid JSON" } },
			{ jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid request" } },
			{ jsonrpc: "2.0", id: 2, error: { code: -32601, message: "unknown method: nope" } },
			{ jsonrpc: "2.0", id: 3, error: { code: -32602, message: "unknown tool: nope" } },
		]);
	});

	test("does not answer responses to unknown requests", async (t) => {
		const input = `{"jsonrpc":"2.0","id":9,"result":{}}
{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"x"}}
{"jsonrpc":"2.0","id":1,"method":"ping"}
`;
		assert.deepEqual(await exchange(t, input, 1), [{ jsonrpc: "2.0", id: 1, result: {} }]);
	});

	test("reports invalid tool arguments as a tool error", async (t) => {
		const input =
			"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"fetch\",\"arguments\":{\"cwd\":\"/\",\"x\":1}}}\n";
		assert.deepEqual(await exchange(t, input, 1), [
			{ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: "unknown argument: x" }], isError: true } },
		]);
	});

	test("does not split messages at Unicode line separators", async (t) => {
		assert.deepEqual(await exchange(t, "{\"jsonrpc\":\"2.0\",\"id\":\"a\u2028b\",\"method\":\"ping\"}\n", 1), [
			{ jsonrpc: "2.0", id: "a\u2028b", result: {} },
		]);
	});

	test("starts through a symlink and exits when stdin closes", async (t) => {
		const root = sandbox(t);
		symlinkSync(SERVER, join(root, "git-mcp.mjs"));
		const child = spawn(process.execPath, [join(root, "git-mcp.mjs")], {
			env: { PATH: process.env.PATH, HOME: "/nonexistent" },
		});
		child.stdin.write("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n");
		const [response] = await once(child.stdout, "data");
		child.stdin.end();
		assert.equal(response.toString(), "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{}}\n");
		assert.deepEqual(await once(child, "exit"), [0, null]);
	});

	test("shutdown kills running commands and removes temporary files", async (t) => {
		const root = sandbox(t);
		const repo = initRepo(root);
		addRemote(root, repo, "origin");
		execFileSync("mkfifo", [join(root, "started")]);
		const reader = spawn("/bin/cat", [join(root, "started")]);
		const server = startServer(t, root, { sshPrelude: `exec 3> '${root}/started'; echo started >&3; sleep 60` });
		const response = server.call("fetch", { cwd: repo });
		await once(reader.stdout, "data");

		const exit = once(server.child, "exit");
		server.child.stdin.end();

		assert.deepEqual(await response, { text: "origin: fetch failed: git failed (SIGKILL)", isError: true });
		assert.deepEqual(await exit, [0, null]);
		assert.deepEqual(readdirSync(join(root, "tmp")), []);
	});

	test("starts with a symlinked jj config that resolves to a regular file", async (t) => {
		const root = sandbox(t);
		const xdg = join(root, "xdg");
		mkdirSync(join(xdg, "jj"), { recursive: true });
		writeFileSync(join(root, "real.toml"), "");
		symlinkSync(join(root, "real.toml"), join(xdg, "jj", "config.toml"));
		const child = spawn(process.execPath, [SERVER], { env: { PATH: process.env.PATH, XDG_CONFIG_HOME: xdg } });
		child.stdin.write("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}\n");
		const [response] = await once(child.stdout, "data");
		child.stdin.end();
		assert.equal(response.toString(), "{\"jsonrpc\":\"2.0\",\"id\":1,\"result\":{}}\n");
		assert.deepEqual(await once(child, "exit"), [0, null]);
	});

	for (
		const [name, prepare, error] of [
			[
				"a dangling jj config symlink",
				(xdg, root) => symlinkSync(join(root, "missing.toml"), join(xdg, "jj", "config.toml")),
				/ENOENT/,
			],
			[
				"a jj config that is a directory",
				(xdg) => mkdirSync(join(xdg, "jj", "config.toml")),
				/not a regular file/,
			],
		]
	) {
		test(`startup fails for ${name}`, async (t) => {
			const root = sandbox(t);
			const xdg = join(root, "xdg");
			mkdirSync(join(xdg, "jj"), { recursive: true });
			prepare(xdg, root);
			const child = spawn(process.execPath, [SERVER], { env: { PATH: process.env.PATH, XDG_CONFIG_HOME: xdg } });
			const [[message], exit] = await Promise.all([
				once(child.stderr, "data"),
				once(child, "exit"),
			]);
			assert.match(message.toString(), error);
			assert.deepEqual(exit, [1, null]);
		});
	}
});
