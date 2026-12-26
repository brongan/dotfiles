"""Export a 2048px PBR GLB via upstream TRELLIS.2 1024_cascade."""

import ctypes
import gc
import os
import resource
import sys
from pathlib import Path

import o_voxel
import torch
from PIL import Image, ImageOps
from trellis2 import models as trellis_models
from trellis2.pipelines import Trellis2ImageTo3DPipeline
from trellis2.representations import MeshWithVoxel

MODEL_ID = "microsoft/TRELLIS.2-4B"
if len(sys.argv) < 3 or sys.argv[1] in ("-h", "--help"):
	raise SystemExit("usage: trellis2-glb <image> <out.glb> [seed=42] [tris=24000]")
img_path, out_glb = Path(sys.argv[1]), Path(sys.argv[2])
seed = int(sys.argv[3]) if len(sys.argv) > 3 else 42
tris = int(sys.argv[4]) if len(sys.argv) > 4 else 24000


def release() -> None:
	gc.collect()
	if torch.cuda.is_available():
		torch.cuda.empty_cache()
	try:
		ctypes.CDLL("libc.so.6").malloc_trim(0)
	except OSError:
		pass


with Image.open(img_path) as raw:
	raw.load()
	image = ImageOps.exif_transpose(raw)

pipe_dir = Path(os.environ["TRELLIS_HOME"]) / "pipe"
pipe_src = str(pipe_dir) if (pipe_dir / "pipeline.json").is_file() else MODEL_ID

Trellis2ImageTo3DPipeline.model_names_to_load = ()
pipe = Trellis2ImageTo3DPipeline.from_pretrained(pipe_src)
specs = pipe._pretrained_args["models"]
if pipe.rembg_model is not None:
	pipe.rembg_model.model.float()
pipe.cuda()


def load(key: str):
	rel = specs[key]
	local = pipe_dir / rel
	if local.with_suffix(".json").is_file():
		ref = str(local)
	elif rel.startswith("ckpts/"):
		ref = f"{MODEL_ID}/{rel}"
	else:
		ref = rel
	# Keep checkpoint init from advancing the CPU RNG used for sampling noise.
	with torch.random.fork_rng(devices=[]):
		model = trellis_models.from_pretrained(ref)
	model.eval()
	return model


pre = pipe.preprocess_image(image)
pipe.rembg_model = None
release()

# Load one stage at a time so 1024_cascade stays within host RAM.
with torch.no_grad():
	torch.manual_seed(seed)
	cond_512, cond_1024 = pipe.get_cond([pre], 512), pipe.get_cond([pre], 1024)
	pipe.image_cond_model = None
	release()

	pipe.models["sparse_structure_flow_model"] = load("sparse_structure_flow_model")
	pipe.models["sparse_structure_decoder"] = load("sparse_structure_decoder")
	coords = pipe.sample_sparse_structure(cond_512, 32, 1)
	pipe.models.clear()
	release()

	flow_lr = load("shape_slat_flow_model_512")
	slat_lr = pipe.sample_shape_slat(cond_512, flow_lr, coords)
	del flow_lr
	release()

	dec = load("shape_slat_decoder")
	dec.to(pipe.device)
	dec.low_vram = True
	hr = dec.upsample(slat_lr, upsample_times=4)
	del dec, slat_lr
	release()

	res = 1024
	hr_unique = torch.cat(
		[hr[:, :1], ((hr[:, 1:] + 0.5) / 512 * (res // 16)).int()], dim=1
	).unique(dim=0)
	del hr

	flow_hr = load("shape_slat_flow_model_1024")
	shape_slat = pipe.sample_shape_slat(cond_1024, flow_hr, hr_unique)
	del flow_hr, hr_unique
	release()

	tex_flow = load("tex_slat_flow_model_1024")
	tex_slat = pipe.sample_tex_slat(cond_1024, tex_flow, shape_slat)
	del tex_flow, cond_512, cond_1024, coords
	release()

	pipe.models["shape_slat_decoder"] = load("shape_slat_decoder")
	meshes, subs = pipe.decode_shape_slat(shape_slat, res)
	del shape_slat
	pipe.models.clear()
	release()

	pipe.models["tex_slat_decoder"] = load("tex_slat_decoder")
	tex_voxels = pipe.decode_tex_slat(tex_slat, subs)
	del tex_slat, subs
	pipe.models.clear()
	release()

	raw_mesh, voxels = meshes[0], tex_voxels[0]
	raw_mesh.fill_holes()
	mesh = MeshWithVoxel(
		raw_mesh.vertices,
		raw_mesh.faces,
		origin=[-0.5, -0.5, -0.5],
		voxel_size=1 / res,
		coords=voxels.coords[:, 1:],
		attrs=voxels.feats,
		voxel_shape=torch.Size([*voxels.shape, *voxels.spatial_shape]),
		layout=pipe.pbr_attr_layout,
	)
	del meshes, tex_voxels, raw_mesh, voxels, pipe
	release()

mesh.simplify(16777216)
# Keep upstream remesh=False (never remesh_project=0) with 2048px full PBR.
glb = o_voxel.postprocess.to_glb(
	vertices=mesh.vertices,
	faces=mesh.faces,
	attr_volume=mesh.attrs,
	coords=mesh.coords,
	attr_layout=mesh.layout,
	voxel_size=mesh.voxel_size,
	aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
	decimation_target=tris,
	texture_size=2048,
	remesh=False,
)
lo, hi = glb.bounds
glb.apply_translation([-0.5 * (lo[0] + hi[0]), -float(lo[1]), -0.5 * (lo[2] + hi[2])])
glb.visual.material.metallicFactor = 0.0
glb.visual.material.roughnessFactor = 1.0
out_glb.parent.mkdir(parents=True, exist_ok=True)
glb.export(str(out_glb), extension_webp=False)

peak_rss_gib = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1024 * 1024)
print(
	f"[export] {out_glb} ({len(glb.faces):,} tris, peak RSS {peak_rss_gib:.2f} GiB)",
	flush=True,
)
