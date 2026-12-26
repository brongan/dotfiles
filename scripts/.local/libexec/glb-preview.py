"""Render a Cycles HIP preview PNG or 360-degree PNG frames for a GLB."""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1 :]
glb_path, out_path = Path(argv[0]).resolve(), Path(argv[1]).resolve()
frames = int(argv[2]) if len(argv) > 2 else 1
if frames < 1:
	raise SystemExit("frames must be >= 1")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

world = bpy.data.worlds.new("Sunlit")
scene.world = world
nt = world.node_tree
nt.nodes.clear()
out, bg, sky = (
	nt.nodes.new("ShaderNodeOutputWorld"),
	nt.nodes.new("ShaderNodeBackground"),
	nt.nodes.new("ShaderNodeTexSky"),
)
sky.sky_type, sky.sun_disc = "MULTIPLE_SCATTERING", False
sky.sun_elevation, sky.sun_rotation = math.radians(38), math.radians(-135)
bg.inputs["Strength"].default_value = 0.05  # Low sky fill prevents washout.
nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

sun = bpy.data.lights.new("Sun", "SUN")
sun.energy, sun.color, sun.angle = 3.8, (1.0, 0.94, 0.82), math.radians(1.2)
sun_obj = bpy.data.objects.new("Sun", sun)
scene.collection.objects.link(sun_obj)
sun_obj.rotation_euler = (math.radians(50), math.radians(8), math.radians(-35))

bpy.ops.mesh.primitive_plane_add(size=100.0)
mat = bpy.data.materials.new("Ground")
bsdf = mat.node_tree.nodes["Principled BSDF"]
bsdf.inputs["Base Color"].default_value = (0.18, 0.18, 0.18, 1.0)
bsdf.inputs["Roughness"].default_value = 0.92
bpy.context.active_object.data.materials.append(mat)

before = set(bpy.data.objects)
bpy.ops.import_scene.gltf(filepath=str(glb_path))
meshes = [
	o
	for o in bpy.data.objects
	if o not in before
	and o.type == "MESH"
	and not o.hide_render
	and any(not c.hide_render for c in o.users_collection)
	and o.data.vertices
]
if not meshes:
	raise RuntimeError(f"No mesh imported from {glb_path}")
bpy.context.view_layer.update()

pts = [o.matrix_world @ Vector(c) for o in meshes for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
size, center = hi - lo, 0.5 * (lo + hi)
vis_lo_z = max(lo.z, 0.0) if hi.z > 0.0 else lo.z
vis_h = max(hi.z - vis_lo_z, 0.0)
target = Vector((center.x, center.y, vis_lo_z + 0.48 * vis_h))
dist = max(size.x, size.y, vis_h, 1e-3) * 2.1

cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam"))
cam.data.lens, cam.data.clip_end = 42.0, 500.0
scene.collection.objects.link(cam)
scene.camera = cam

scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "HIP"
prefs.get_devices()
for dev in prefs.devices:
	dev.use = dev.type == "HIP"
if not any(d.use for d in prefs.devices):
	raise RuntimeError("No HIP GPU found")
scene.cycles.device = "GPU"
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.cycles.transparent_max_bounces = 24
scene.render.use_persistent_data = frames > 1
scene.render.resolution_x, scene.render.resolution_y = 1280, 800
scene.render.image_settings.file_format = "PNG"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "None"
scene.view_settings.exposure = 0.0

bx, by, bz = 0.55 * dist, -0.92 * dist, 0.42 * dist
(out_path.parent if frames == 1 else out_path).mkdir(parents=True, exist_ok=True)
for i in range(frames):
	t = 2.0 * math.pi * i / frames
	c, s = math.cos(t), math.sin(t)
	cam.location = target + Vector((bx * c - by * s, bx * s + by * c, bz))
	cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
	scene.render.filepath = str(
		out_path if frames == 1 else out_path / f"frame_{i:04d}.png"
	)
	bpy.ops.render.render(write_still=True)
