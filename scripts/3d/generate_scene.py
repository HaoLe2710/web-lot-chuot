"""Build the original desk setup hero and export reusable GLB assets.

Run from the repository root:
  blender -b --python scripts/3d/generate_scene.py

The scene is intentionally procedural so the geometry can be regenerated without
shipping Blender source binaries into the frontend package.
"""

from __future__ import annotations

import math
import os
import sys
from pathlib import Path

import bpy
from mathutils import Vector


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "frontend" / "customer" / "public" / "models"
RENDER = ROOT / "frontend" / "customer" / "public" / "storefront-assets" / "hero-3d-blender.png"
ARTWORK = ROOT / "frontend" / "customer" / "public" / "demo-local-art" / "cobalt-rift.png"


def material(name: str, color: tuple[float, float, float, float], roughness=0.48, metallic=0.0):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = color
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    return mat


def rounded_box(name: str, location, scale, mat, bevel=0.08):
    bpy.ops.mesh.primitive_cube_add(location=location)
    obj = bpy.context.object
    obj.name = name
    obj.scale = (scale[0] / 2, scale[1] / 2, scale[2] / 2)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    modifier = obj.modifiers.new("Soft bevel", "BEVEL")
    modifier.width = bevel
    modifier.segments = 4
    modifier.limit_method = "ANGLE"
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)
    return obj


def curve_rectangle(name: str, width: float, depth: float, z: float, mat, bevel=0.018):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = bevel
    curve.bevel_resolution = 3
    spline = curve.splines.new("POLY")
    points = [
        (-width / 2, -depth / 2, z),
        (width / 2, -depth / 2, z),
        (width / 2, depth / 2, z),
        (-width / 2, depth / 2, z),
        (-width / 2, -depth / 2, z),
    ]
    spline.points.add(len(points) - 1)
    for point, co in zip(spline.points, points):
        point.co = (*co, 1.0)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def curved_screen(name: str, width=6.0, height=2.25, depth=0.30, radius=0.46):
    mesh = bpy.data.meshes.new(name)
    cols, rows = 48, 12
    verts = []
    faces = []
    for row in range(rows + 1):
        z = height * row / rows - height / 2
        for col in range(cols + 1):
            x = width * col / cols - width / 2
            normalized = x / (width / 2)
            # The panel bows toward the viewer at its center and rolls away at
            # both edges, giving the ultrawide silhouette a readable radius.
            y = -depth - radius * (normalized * normalized)
            verts.append((x, y, z))
    for row in range(rows):
        for col in range(cols):
            a = row * (cols + 1) + col
            faces.append((a, a + 1, a + cols + 2, a + cols + 1))
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    for polygon in mesh.polygons:
        polygon.use_smooth = True
    uv_layer = mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        for loop_index in poly.loop_indices:
            vertex = mesh.vertices[mesh.loops[loop_index].vertex_index].co
            uv_layer.data[loop_index].uv = (vertex.x / width + 0.5, vertex.z / height + 0.5)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def create_wallpaper():
    image = bpy.data.images.new("Monitor Cinematic Wallpaper", width=768, height=256)
    pixels = []
    for y in range(256):
        for x in range(768):
            u = x / 767
            v = y / 255
            glow = max(0.0, 1.0 - abs(u - 0.28) * 3.6) * (1.0 - v * 0.35)
            blue = 0.035 + glow * 0.18 + (1.0 - v) * 0.025
            coral = max(0.0, 1.0 - abs(u - 0.78) * 5.5) * max(0.0, 1.0 - v * 0.75)
            pixels.extend((0.012 + coral * 0.18, 0.028 + coral * 0.055, blue + coral * 0.025, 1.0))
    image.pixels = pixels
    image.filepath_raw = str(ROOT / "frontend" / "customer" / "public" / "storefront-assets" / "monitor-wallpaper.png")
    image.file_format = "PNG"
    image.save()
    return image


def add_screen_material(obj):
    mat = material("Monitor Glass Wallpaper", (0.012, 0.028, 0.075, 1), 0.16, 0.04)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    wallpaper = create_wallpaper()
    texture = mat.node_tree.nodes.new("ShaderNodeTexImage")
    texture.image = wallpaper
    mat.node_tree.links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
    mat.node_tree.links.new(texture.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 0.72
    bsdf.inputs["Metallic"].default_value = 0.08
    obj.data.materials.append(mat)


def build_monitor(mats):
    housing = rounded_box("MonitorHousing", (0, 0.11, 4.05), (6.34, 0.34, 2.48), mats["black"], 0.18)
    screen = curved_screen("MonitorScreen", 5.88, 2.18, 0.20, 0.22)
    screen.location = (0, -0.16, 4.05)
    add_screen_material(screen)
    bezel_top = rounded_box("MonitorTopBezel", (0, -0.10, 5.17), (5.94, 0.16, 0.10), mats["black"], 0.04)
    bezel_bottom = rounded_box("MonitorBottomBezel", (0, -0.10, 2.93), (5.94, 0.16, 0.12), mats["black"], 0.04)
    bezel_left = rounded_box("MonitorLeftBezel", (-2.98, -0.10, 4.05), (0.10, 0.16, 2.20), mats["black"], 0.04)
    bezel_right = rounded_box("MonitorRightBezel", (2.98, -0.10, 4.05), (0.10, 0.16, 2.20), mats["black"], 0.04)
    stand = rounded_box("MonitorStand", (0, 0.10, 2.78), (0.30, 0.34, 1.48), mats["metal"], 0.075)
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.22, depth=0.16, location=(0, -0.01, 3.16), rotation=(math.radians(90), 0, 0))
    hinge = bpy.context.object
    hinge.name = "MonitorStandHinge"
    hinge.data.materials.append(mats["metal"])
    base = rounded_box("MonitorBase", (0, 0.10, 2.08), (2.72, 0.78, 0.15), mats["metal"], 0.07)
    base.rotation_euler[2] = math.radians(1)
    base_front = rounded_box("MonitorBaseFront", (0, -0.16, 2.13), (1.92, 0.24, 0.08), mats["metal"], 0.035)
    return [housing, screen, bezel_top, bezel_bottom, bezel_left, bezel_right, stand, hinge, base, base_front]


def build_keyboard(mats):
    objects = [rounded_box("KeyboardCase", (-2.9, -1.15, 0.43), (2.35, 0.92, 0.16), mats["black"], 0.08)]
    key_mat = mats["key"]
    for row in range(5):
        count = 13 if row < 4 else 10
        offset = 0.0 if row < 4 else 0.32
        for col in range(count):
            x = -3.88 + offset + col * 0.15
            y = -1.48 + row * 0.17
            key = rounded_box(f"Key_{row}_{col}", (x, y, 0.56), (0.115, 0.12, 0.10), key_mat, 0.025)
            objects.append(key)
    objects.append(rounded_box("Spacebar", (-2.88, -0.80, 0.56), (0.76, 0.12, 0.10), key_mat, 0.025))
    return objects


def build_mouse(mats):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, location=(2.95, -1.22, 0.54))
    mouse = bpy.context.object
    mouse.name = "GamingMouseShell"
    mouse.scale = (0.47, 0.78, 0.28)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mouse.data.materials.append(mats["mouse"])
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.09, depth=0.10, location=(2.95, -1.05, 0.78), rotation=(math.radians(90), 0, 0))
    wheel = bpy.context.object
    wheel.name = "MouseScrollWheel"
    wheel.data.materials.append(mats["metal"])
    return [mouse, wheel]


def build_desk_mat(mats):
    base = rounded_box("DeskMat", (0, -1.02, 0.18), (7.85, 3.35, 0.12), mats["rubber"], 0.12)
    top = rounded_box("DeskMatTop", (0, -1.02, 0.245), (7.74, 3.24, 0.035), mats["fabric"], 0.10)
    top.data.materials.clear()
    image_mat = bpy.data.materials.new("DeskMat Artwork")
    image_mat.use_nodes = True
    nodes = image_mat.node_tree.nodes
    links = image_mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    if ARTWORK.exists():
        image = bpy.data.images.load(str(ARTWORK), check_existing=True)
        texture = nodes.new("ShaderNodeTexImage")
        texture.image = image
        links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
        bsdf.inputs["Roughness"].default_value = 0.58
    else:
        bsdf.inputs["Base Color"].default_value = (0.05, 0.06, 0.08, 1)
    top.data.materials.append(image_mat)
    stitch = curve_rectangle("DeskMatStitchedEdge", 7.77, 3.27, 0.285, mats["stitch"], 0.018)
    return [base, top, stitch]


def export_selection(objects, path):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.export_scene.gltf(filepath=str(path), export_format="GLB", use_selection=True, export_materials="EXPORT", export_texcoords=True, export_normals=True)


def setup_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)
    for datablocks in (bpy.data.meshes, bpy.data.curves, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for datablock in list(datablocks):
            if datablock.users == 0:
                datablocks.remove(datablock)

    mats = {
        "black": material("Black Polymer", (0.012, 0.017, 0.026, 1), 0.30, 0.22),
        "metal": material("Brushed Metal", (0.12, 0.15, 0.20, 1), 0.22, 0.78),
        "key": material("Keycaps", (0.34, 0.38, 0.46, 1), 0.30, 0.05),
        "mouse": material("Mouse Shell", (0.018, 0.028, 0.044, 1), 0.26, 0.18),
        "rubber": material("Desk Mat Rubber", (0.012, 0.015, 0.020, 1), 0.72, 0.0),
        "fabric": material("Desk Mat Fabric", (0.08, 0.10, 0.14, 1), 0.62, 0.0),
        "stitch": material("Stitched Edge", (0.24, 0.28, 0.34, 1), 0.50, 0.0),
        "desk": material("Graphite Desk", (0.018, 0.025, 0.035, 1), 0.38, 0.08),
    }
    desk = rounded_box("DesktopSurface", (0, 0, -0.04), (10.8, 5.9, 0.18), mats["desk"], 0.12)
    monitor = build_monitor(mats)
    keyboard = build_keyboard(mats)
    mouse = build_mouse(mats)
    deskmat = build_desk_mat(mats)

    bpy.ops.object.camera_add(location=(0, -12.3, 7.6))
    camera = bpy.context.object
    camera.name = "HeroCamera"
    camera.data.lens = 53
    camera.data.sensor_width = 36
    direction = Vector((0, -0.45, 1.55)) - camera.location
    camera.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = camera

    world = bpy.context.scene.world or bpy.data.worlds.new("HeroWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.003, 0.005, 0.009, 1)
    world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.16

    for name, location, energy, size, color in [
        ("KeyLight", (-4.5, -4, 7), 1550, 5.5, (0.72, 0.82, 1.0)),
        ("FillLight", (4.5, -1, 5), 1050, 4.5, (0.36, 0.50, 0.88)),
        ("TopLight", (0, 1.5, 8), 1250, 3.5, (0.62, 0.72, 1.0)),
        ("RimLight", (4.2, 2.8, 5.2), 950, 2.5, (1.0, 0.34, 0.20)),
    ]:
        bpy.ops.object.light_add(type="AREA", location=location)
        light = bpy.context.object
        light.name = name
        light.data.energy = energy
        light.data.shape = "DISK"
        light.data.size = size
        light.data.color = color
        light.rotation_euler = (math.radians(18), 0, 0)
        light.rotation_euler = (Vector((0, -0.4, 1.2)) - light.location).to_track_quat("-Z", "Y").to_euler()

    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 1600
    scene.render.resolution_y = 900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = str(RENDER)
    scene.render.film_transparent = False
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.look = "AgX - Medium High Contrast"
    return desk, monitor, keyboard, mouse, deskmat


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    desk, monitor, keyboard, mouse, deskmat = setup_scene()
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "desk-setup.blend"))
    export_selection(monitor, OUT / "monitor.glb")
    export_selection(keyboard, OUT / "keyboard.glb")
    export_selection(mouse, OUT / "mouse.glb")
    export_selection(deskmat, OUT / "deskmat.glb")
    export_selection([desk, *monitor, *keyboard, *mouse, *deskmat], OUT / "desk-setup.glb")
    bpy.ops.render.render(write_still=True)
    print("Generated Blender scene and exports in", OUT)


if __name__ == "__main__":
    main()
