// BallMarker — ground contact blob + pulsing ring under the ball so it stays
// readable over white pitch lines, legs and bloom.
// createBallMarker(scene) -> { group, update(ball, speed, time), dispose() }

import * as THREE from 'three';
import { BALL } from '../core/constants.js';

export function createBallMarker(scene, parent) {
  const group = new THREE.Group();
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 24),
    new THREE.MeshBasicMaterial({ color: 0x05070c, transparent: true, opacity: 0.5, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.022;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.58, 28),
    // depthTest off: the ring stays readable when a player (or the goal frame)
    // stands between the camera and the ball — the #1 readability complaint.
    new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.032;
  ring.renderOrder = 6;
  group.add(blob, ring);
  (parent || scene).add(group);

  function update(ball, speed, time = 0) {
    const lift = Math.min(1, Math.max(0, ball.pos.y - BALL.R) / 2.5);
    group.position.set(ball.pos.x, 0, ball.pos.z);
    blob.scale.setScalar(1 + lift * 0.55);
    blob.material.opacity = 0.5 * (1 - lift * 0.55);
    ring.scale.setScalar(1 + lift * 0.35 + Math.min(0.12, speed * 0.006) * (0.6 + 0.4 * Math.sin(time * 18)));
    ring.material.opacity = Math.min(0.95, 0.62 + speed * 0.012);
  }
  function dispose() {
    (parent || scene).remove(group);
    blob.geometry.dispose(); blob.material.dispose();
    ring.geometry.dispose(); ring.material.dispose();
  }
  return { group, update, dispose };
}
