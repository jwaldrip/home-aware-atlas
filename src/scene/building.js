// Three.js meshes for the measured layout: floors, cut-away walls, openings, objects, outlines.
import * as THREE from 'three';

const FLOOR_DEPTH = 0.08;

function shapeOf(floor) {
  const shape = new THREE.Shape();
  floor.forEach(([x, z], i) => (i === 0 ? shape.moveTo(x, -z) : shape.lineTo(x, -z)));
  shape.closePath();
  return shape;
}

function loopPositions(floor, y) {
  const pos = [];
  for (let i = 0; i < floor.length; i++) {
    const [x0, z0] = floor[i];
    const [x1, z1] = floor[(i + 1) % floor.length];
    pos.push(x0, y, z0, x1, y, z1);
  }
  return pos;
}

export class Building {
  /**
   * @param {ReturnType<import('./layout.js').buildLayout>} layout
   * @param {Record<string,string>} tones resolved tone colors
   */
  constructor(layout, tones) {
    this.layout = layout;
    this.tones = tones;
    this.group = new THREE.Group();
    this.group.name = 'building';
    this.disposables = [];
    this.floors = new Map();
    this.pickables = [];
    this.walls = [];

    const own = (x) => { this.disposables.push(x); return x; };
    this.floorBase = new THREE.Color('#d8d1c4');
    this.floorSelected = this.floorBase.clone().lerp(new THREE.Color(tones.selected), 0.22);
    this.wallMaterial = own(new THREE.MeshStandardMaterial({ color: '#f4f1eb', roughness: 0.95, metalness: 0 }));
    this.wallFaded = own(new THREE.MeshStandardMaterial({ color: '#f4f1eb', roughness: 0.95, transparent: true, opacity: 0.14, depthWrite: false }));
    this.objectMaterial = own(new THREE.MeshStandardMaterial({ color: '#bdb5a8', roughness: 1 }));
    this.doorMaterial = own(new THREE.MeshStandardMaterial({ color: '#a47d57', roughness: 0.8 }));
    this.windowMaterial = own(new THREE.MeshStandardMaterial({ color: '#a9d0e6', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.55, depthWrite: false }));
    this.stairMaterial = own(new THREE.MeshStandardMaterial({ color: '#cbbfae', roughness: 0.9 }));
    this.outlineMaterial = own(new THREE.LineBasicMaterial({ color: '#2f2d29', transparent: true, opacity: 0.6 }));
    this.selectedMaterial = own(new THREE.LineBasicMaterial({ color: tones.selected, depthTest: false }));
    this.linkMaterial = own(new THREE.LineDashedMaterial({ color: tones.passage, dashSize: 0.18, gapSize: 0.12, depthTest: false }));

    this.solid = new THREE.Group();
    this.outlines = new THREE.Group();
    this.overlay = new THREE.Group();
    this.group.add(this.solid, this.outlines, this.overlay);

    const unitBox = own(new THREE.BoxGeometry(1, 1, 1));

    for (const room of layout.rooms) {
      const geom = own(new THREE.ExtrudeGeometry(shapeOf(room.floor), { depth: FLOOR_DEPTH, bevelEnabled: false }));
      geom.rotateX(-Math.PI / 2);
      geom.translate(0, room.elevation - FLOOR_DEPTH, 0);
      const mat = own(new THREE.MeshStandardMaterial({ color: this.floorBase, roughness: 0.9, emissive: '#000000' }));
      const mesh = new THREE.Mesh(geom, mat);
      mesh.userData.roomId = room.id;
      mesh.name = `floor:${room.id}`;
      this.solid.add(mesh);
      this.floors.set(room.id, mesh);
      this.pickables.push(mesh);

      const lines = own(new THREE.BufferGeometry());
      lines.setAttribute('position', new THREE.Float32BufferAttribute([
        ...loopPositions(room.floor, room.elevation + 0.01),
        ...loopPositions(room.floor, room.elevation + room.height),
      ], 3));
      this.outlines.add(new THREE.LineSegments(lines, this.outlineMaterial));
      const sel = own(new THREE.BufferGeometry());
      sel.setAttribute('position', new THREE.Float32BufferAttribute(loopPositions(room.floor, room.elevation + 0.02), 3));
      const selLine = new THREE.LineSegments(sel, this.selectedMaterial);
      selLine.visible = false;
      selLine.renderOrder = 20;
      selLine.userData.roomId = room.id;
      this.overlay.add(selLine);
      mesh.userData.selection = selLine;
    }

    for (const w of layout.walls) {
      const mesh = new THREE.Mesh(unitBox, this.wallMaterial);
      mesh.scale.set(w.length + w.thickness, w.height, w.thickness);
      mesh.position.set(w.mid[0], w.elevation + w.height / 2, w.mid[1]);
      mesh.rotation.y = w.yaw;
      mesh.userData.wall = w;
      this.solid.add(mesh);
      this.walls.push(mesh);
    }

    for (const o of layout.openings) {
      if (o.kind === 'opening') continue;
      if (o.kind === 'stairs') {
        const steps = 6;
        const run = 0.26;
        for (let s = 0; s < steps; s++) {
          const step = new THREE.Mesh(unitBox, this.stairMaterial);
          const rise = (o.height / steps) * (s + 1);
          const along = (s - (steps - 1) / 2) * run;
          step.scale.set(o.width, rise, run);
          step.position.set(o.center[0] + o.normal[0] * along, (o.center[1] - o.height / 2) + rise / 2, o.center[2] + o.normal[2] * along);
          step.rotation.y = o.yaw;
          this.solid.add(step);
        }
        continue;
      }
      const isWindow = o.kind === 'window';
      const mesh = new THREE.Mesh(unitBox, isWindow ? this.windowMaterial : this.doorMaterial);
      mesh.scale.set(o.width, o.height, isWindow ? 0.13 : 0.16);
      mesh.position.set(o.center[0], o.center[1], o.center[2]);
      mesh.rotation.y = o.yaw;
      mesh.renderOrder = isWindow ? 2 : 0;
      mesh.userData.opening = o.id;
      this.solid.add(mesh);
      const edges = own(new THREE.EdgesGeometry(unitBox));
      const frame = new THREE.LineSegments(edges, this.outlineMaterial);
      frame.scale.copy(mesh.scale);
      frame.position.copy(mesh.position);
      frame.rotation.copy(mesh.rotation);
      this.outlines.add(frame);
    }

    const objectEdges = own(new THREE.EdgesGeometry(unitBox));
    for (const o of layout.objects) {
      const mesh = new THREE.Mesh(unitBox, this.objectMaterial);
      mesh.scale.set(o.size[0], o.size[1], o.size[2]);
      mesh.position.set(o.center[0], o.center[1], o.center[2]);
      mesh.rotation.y = o.yaw;
      this.solid.add(mesh);
      const e = new THREE.LineSegments(objectEdges, this.outlineMaterial);
      e.scale.copy(mesh.scale); e.position.copy(mesh.position); e.rotation.copy(mesh.rotation);
      this.outlines.add(e);
    }

    this.linkLines = new THREE.Group();
    for (const l of layout.links) {
      if (!l.manual || !l.ends) continue;
      const g = own(new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(l.ends[0][0], l.ends[0][1] + 0.05, l.ends[0][2]),
        new THREE.Vector3(l.ends[1][0], l.ends[1][1] + 0.05, l.ends[1][2]),
      ]));
      const line = new THREE.Line(g, this.linkMaterial);
      line.computeLineDistances();
      line.renderOrder = 15;
      this.linkLines.add(line);
    }
    this.linkLines.visible = false;
    this.overlay.add(this.linkLines);

    this._wallCam = new THREE.Vector3(NaN, NaN, NaN);
  }

  /** dollhouse: solid floors and walls; photo: outlines over the photographic scene. */
  setMode(mode) {
    const photo = mode === 'photo';
    // Over the photographic scene only the selection outline and links draw.
    this.solid.visible = !photo;
    this.outlines.visible = !photo;
  }

  setSelected(roomId) {
    for (const [id, mesh] of this.floors) mesh.userData.selection.visible = id === roomId;
    this.selected = roomId;
  }

  setLinksVisible(v) { this.linkLines.visible = v; }

  /** Tint floors by layer state. tints: Map roomID -> {tone, strength}. */
  setTints(tints) {
    for (const [id, mesh] of this.floors) {
      const t = tints.get(id);
      const mat = mesh.material;
      if (t && this.tones[t.tone]) {
        mat.emissive.setStyle(this.tones[t.tone]);
        mat.emissiveIntensity = 0.1 + 0.25 * t.strength;
      } else {
        mat.emissive.setRGB(0, 0, 0);
        mat.emissiveIntensity = 0;
      }
      mat.color.copy(id === this.selected ? this.floorSelected : this.floorBase);
    }
  }

  /** Fade walls standing between the camera and their room's interior. Returns true if changed. */
  updateCutaway(cameraPosition) {
    if (this._wallCam.distanceToSquared(cameraPosition) < 1e-4) return false;
    this._wallCam.copy(cameraPosition);
    for (const mesh of this.walls) {
      const w = mesh.userData.wall;
      const facing = w.outward[0] * (cameraPosition.x - w.mid[0]) + w.outward[1] * (cameraPosition.z - w.mid[1]);
      const above = cameraPosition.y > w.elevation + w.height;
      mesh.material = facing > 0 && (above || facing > 0.2) ? this.wallFaded : this.wallMaterial;
    }
    return true;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.group.clear();
  }
}
