"""Headless Blender turntable renderer.

Usage:
  blender --background --python render_turntable.py -- \
      --input PATH --output DIR [--angles 4] [--size 768] \
      [--video] [--video-frames 60] [--video-fps 30] \
      [--bg-color 0.5,0.5,0.5]

Behavior:
  * Imports a 3D asset of any supported format (glb/gltf/vrm/obj/fbx/stl/ply/dae/3ds).
  * Frames the object using camera FOV, not a fixed bounding-box multiplier. This
    keeps small objects (rings, amulets) properly filling the frame.
  * Renders N evenly-spaced still angles as angle_0.png .. angle_{N-1}.png.
  * If --video is passed, additionally renders a smooth turntable MP4 at the same
    radius, --video-frames frames over a 360° rotation.

Print contract (read by the Node worker):
  IMPORT:<path>
  IMPORTED_MESHES:<count>
  CAMERA:fov_v=<rad> distance=<units> radius=<units>
  RENDERED:<path>             (one per still angle)
  VIDEO:<path>                (if --video)
  DONE
"""

import argparse
import math
import os
import sys

import bpy
from mathutils import Vector


def parse_args() -> argparse.Namespace:
    argv = sys.argv
    if "--" in argv:
        argv = argv[argv.index("--") + 1:]
    else:
        argv = []
    p = argparse.ArgumentParser()
    p.add_argument("--input", required=True)
    p.add_argument("--output", required=True)
    p.add_argument("--angles", type=int, default=4)
    p.add_argument("--size", type=int, default=768)
    p.add_argument("--video", action="store_true",
                   help="Also render a turntable MP4 to <output>/turntable.mp4")
    p.add_argument("--video-frames", type=int, default=60,
                   help="Number of frames for the turntable video (default 60).")
    p.add_argument("--video-fps", type=int, default=30,
                   help="Frames per second for the turntable video (default 30).")
    p.add_argument("--bg-color", default="0.5,0.5,0.5",
                   help="Background color as 'r,g,b' in 0..1 range. Default neutral mid-gray "
                        "so the vision model sees clear edges on both light and dark products.")
    p.add_argument("--margin", type=float, default=1.15,
                   help="Multiplier on the fit-to-frame distance. 1.0 = tight fit, "
                        "1.15 = ~15%% headroom (default).")
    return p.parse_args(argv)


def parse_bg_color(value: str) -> tuple[float, float, float, float]:
    parts = [p.strip() for p in value.split(",")]
    if len(parts) != 3:
        return (0.5, 0.5, 0.5, 1.0)
    try:
        r, g, b = (float(p) for p in parts)
        return (max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)), 1.0)
    except ValueError:
        return (0.5, 0.5, 0.5, 1.0)


def clear_scene() -> None:
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.textures, bpy.data.images):
        for item in list(block):
            block.remove(item)


def import_asset(path: str) -> None:
    ext = os.path.splitext(path)[1].lower()
    print(f"IMPORT:{path}", flush=True)
    if ext in (".glb", ".gltf"):
        bpy.ops.import_scene.gltf(filepath=path)
    elif ext == ".vrm":
        # VRM is a glTF profile; the standard glTF importer reads the geometry.
        # If the user has a dedicated VRM addon installed Blender will use it via
        # the file association, otherwise this fallback gets the mesh in place.
        try:
            bpy.ops.import_scene.gltf(filepath=path)
        except Exception:
            raise RuntimeError("VRM import requires the glTF importer or the VRM addon.")
    elif ext == ".obj":
        if hasattr(bpy.ops.wm, "obj_import"):
            bpy.ops.wm.obj_import(filepath=path)
        else:
            bpy.ops.import_scene.obj(filepath=path)
    elif ext == ".fbx":
        bpy.ops.import_scene.fbx(filepath=path)
    elif ext == ".stl":
        if hasattr(bpy.ops.wm, "stl_import"):
            bpy.ops.wm.stl_import(filepath=path)
        else:
            bpy.ops.import_mesh.stl(filepath=path)
    elif ext == ".ply":
        if hasattr(bpy.ops.wm, "ply_import"):
            bpy.ops.wm.ply_import(filepath=path)
        else:
            bpy.ops.import_mesh.ply(filepath=path)
    elif ext == ".dae":
        bpy.ops.wm.collada_import(filepath=path)
    elif ext == ".3ds":
        bpy.ops.import_scene.autodesk_3ds(filepath=path)
    else:
        raise RuntimeError(f"Unsupported extension: {ext}")
    mesh_count = len([obj for obj in bpy.data.objects if obj.type == "MESH"])
    print(f"IMPORTED_MESHES:{mesh_count}", flush=True)


def scene_bounds() -> tuple[Vector, Vector]:
    """Tight world-space AABB across all mesh objects."""
    min_v = Vector((float("inf"),) * 3)
    max_v = Vector((float("-inf"),) * 3)
    found = False
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        found = True
        for corner in obj.bound_box:
            world = obj.matrix_world @ Vector(corner)
            for i in range(3):
                if world[i] < min_v[i]:
                    min_v[i] = world[i]
                if world[i] > max_v[i]:
                    max_v[i] = world[i]
    if not found:
        return Vector((-0.5, -0.5, -0.5)), Vector((0.5, 0.5, 0.5))
    return min_v, max_v


def setup_lighting(bg_color: tuple[float, float, float, float]) -> None:
    bpy.ops.object.light_add(type="SUN", location=(5, -5, 10))
    sun = bpy.context.object
    sun.data.energy = 3.0
    bpy.ops.object.light_add(type="AREA", location=(-5, 5, 5))
    area = bpy.context.object
    area.data.energy = 500.0
    area.data.size = 5.0
    world = bpy.data.worlds.get("World") or bpy.data.worlds.new("World")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = bg_color
        bg.inputs[1].default_value = 1.0


def setup_camera_fit(
    target: Vector,
    bbox_radius: float,
    aspect: float,
    margin: float,
) -> tuple[bpy.types.Object, float]:
    """Create a camera and place it at a distance that frames a sphere of radius
    bbox_radius using the camera's own FOV. Returns (cam, distance_units).

    distance = bbox_radius / sin(half_fov) * margin

    half_fov uses the smaller of the two FOVs (vertical vs horizontal) so the
    object fits in both dimensions regardless of aspect ratio.
    """
    bpy.ops.object.camera_add()
    cam = bpy.context.object
    cam.data.lens = 50          # 50mm classic neutral focal length
    cam.data.sensor_fit = "AUTO"

    # Blender's camera.angle is the FOV along the *longer* sensor edge.
    # Derive both vertical and horizontal FOVs from sensor dimensions.
    sensor_w = cam.data.sensor_width
    sensor_h = cam.data.sensor_height if cam.data.sensor_fit == "VERTICAL" else sensor_w / max(aspect, 1e-6)
    f = cam.data.lens
    fov_h = 2.0 * math.atan(sensor_w / (2.0 * f))
    fov_v = 2.0 * math.atan(sensor_h / (2.0 * f))
    half_fov = min(fov_h, fov_v) / 2.0
    half_fov = max(half_fov, 1e-3)  # safety: never divide by zero

    distance = (bbox_radius / math.sin(half_fov)) * margin

    # Set clipping so very small or very large objects both render.
    cam.data.clip_start = max(distance * 0.001, 1e-5)
    cam.data.clip_end = max(distance * 100.0, 1.0)

    # Initial placement; will be moved per angle.
    cam.location = (distance, 0.0, distance * 0.3)

    # Look at the centre of the object.
    track = cam.constraints.new(type="TRACK_TO")
    empty = bpy.data.objects.new("CamTarget", None)
    empty.location = target
    bpy.context.scene.collection.objects.link(empty)
    track.target = empty
    track.track_axis = "TRACK_NEGATIVE_Z"
    track.up_axis = "UP_Y"

    bpy.context.scene.camera = cam
    print(f"CAMERA:fov_v={fov_v:.4f} distance={distance:.4f} radius={bbox_radius:.4f}", flush=True)
    return cam, distance


def configure_render(size: int) -> None:
    scene = bpy.context.scene
    # Prefer EEVEE Next when available (Blender 4.2+), otherwise legacy EEVEE.
    engine_options = [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties["engine"].enum_items]
    if "BLENDER_EEVEE_NEXT" in engine_options:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    elif "BLENDER_EEVEE" in engine_options:
        scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"


def render_stills(
    cam: bpy.types.Object,
    center: Vector,
    distance: float,
    angles: int,
    output_dir: str,
) -> list[str]:
    written: list[str] = []
    for i in range(angles):
        angle = (2.0 * math.pi * i) / max(angles, 1)
        cam.location = (
            center.x + distance * math.cos(angle),
            center.y + distance * math.sin(angle),
            center.z + distance * 0.25,
        )
        out_path = os.path.join(output_dir, f"angle_{i}.png")
        bpy.context.scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        if not os.path.exists(out_path):
            raise RuntimeError(f"Render completed but file was not created: {out_path}")
        print(f"RENDERED:{out_path}", flush=True)
        written.append(out_path)
    return written


def render_video(
    cam: bpy.types.Object,
    center: Vector,
    distance: float,
    frames: int,
    fps: int,
    size: int,
    output_dir: str,
) -> str:
    """Animate the camera in a full 360° loop and render to MP4.

    Uses Blender's FFMPEG output. Returns the absolute path to the written file.
    """
    scene = bpy.context.scene

    # Clear any prior animation data on the camera so previous renders don't interfere.
    cam.animation_data_clear()
    scene.frame_start = 1
    scene.frame_end = max(frames, 2)
    scene.render.fps = max(fps, 1)
    scene.render.resolution_x = size
    scene.render.resolution_y = size

    # Keyframe camera location around the full loop. Frame N+1 == frame 1 so the loop closes seamlessly.
    for frame_index in range(frames):
        scene.frame_set(frame_index + 1)
        angle = (2.0 * math.pi * frame_index) / max(frames, 1)
        cam.location = (
            center.x + distance * math.cos(angle),
            center.y + distance * math.sin(angle),
            center.z + distance * 0.25,
        )
        cam.keyframe_insert(data_path="location", frame=frame_index + 1)

    # Linear interpolation for steady rotation.
    if cam.animation_data and cam.animation_data.action:
        for fcurve in cam.animation_data.action.fcurves:
            for kp in fcurve.keyframe_points:
                kp.interpolation = "LINEAR"

    # Configure FFMPEG output.
    scene.render.image_settings.file_format = "FFMPEG"
    scene.render.ffmpeg.format = "MPEG4"
    scene.render.ffmpeg.codec = "H264"
    scene.render.ffmpeg.constant_rate_factor = "MEDIUM"
    scene.render.ffmpeg.ffmpeg_preset = "GOOD"
    scene.render.ffmpeg.audio_codec = "NONE"

    out_path = os.path.join(output_dir, "turntable.mp4")
    # Blender appends frame numbers if the filepath doesn't end with the desired
    # container extension for movie output; setting it directly is fine for FFMPEG.
    scene.render.filepath = out_path
    bpy.ops.render.render(animation=True)

    # Blender may emit "turntable0001-XXXX.mp4" depending on version. Look for the actual file.
    actual = out_path if os.path.exists(out_path) else None
    if not actual:
        # Find any .mp4 written in the output dir during this call.
        for name in os.listdir(output_dir):
            if name.lower().endswith(".mp4") and name.startswith("turntable"):
                actual = os.path.join(output_dir, name)
                break
    if not actual:
        raise RuntimeError("Video render completed but no MP4 was found in the output directory.")
    print(f"VIDEO:{actual}", flush=True)
    return actual


def main() -> int:
    args = parse_args()
    os.makedirs(args.output, exist_ok=True)
    bg_color = parse_bg_color(args.bg_color)

    clear_scene()
    import_asset(args.input)

    min_v, max_v = scene_bounds()
    center = (min_v + max_v) / 2.0
    bbox_radius = ((max_v - min_v).length) / 2.0
    if bbox_radius < 1e-6:
        # Degenerate bounds (empty mesh or single point) — use a small fallback.
        bbox_radius = 0.5

    setup_lighting(bg_color)
    cam, distance = setup_camera_fit(
        target=center,
        bbox_radius=bbox_radius,
        aspect=1.0,
        margin=max(args.margin, 1.0),
    )
    configure_render(args.size)

    # Stills first (consume their PNG output settings).
    render_stills(cam, center, distance, args.angles, args.output)

    # Video pass (switches output settings to FFMPEG and animates the camera).
    if args.video:
        try:
            render_video(
                cam=cam,
                center=center,
                distance=distance,
                frames=max(args.video_frames, 2),
                fps=max(args.video_fps, 1),
                size=args.size,
                output_dir=args.output,
            )
        except Exception as e:
            # Don't fail the whole render if only the video step fails — stills are the
            # critical output for the AI pipeline.
            print(f"VIDEO_ERROR:{e}", flush=True)

    print("DONE", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
