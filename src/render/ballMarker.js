// BallMarker — ground contact blob + pulsing ring under the ball so it stays
// readable over white pitch lines, legs and bloom.
// createBallMarker(scene) -> { group, update(ball, speed, time), dispose() }

import * as THREE from 'three';
import { BALL } from '../core/constants.js';

export function createBallMarker(scene, parent) {
  const group = new THREE.Group();
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.34, 24),
    new THREE.MeshBasicMaterial({ color: 0x05070c, transparent: true, opacity: 0.5, depthWrite: false })
  );
  blob.rotation.x = -Math.PI / 2;
  blob.position.y = 0.022;
  const ring = new THREE.Mesh(
    // Tight around the ball (1.1 m wide before): at 6 m distance a bigger ring projected
    // across the carrier's thighs and read as a hoop worn around the waist.
    new THREE.RingGeometry(0.26, 0.38, 28),
    // depthTest off: the ring stays readable when a player (or the goal frame)
    // stands between the camera and the ball — the #1 readability complaint.
    new THREE.MeshBasicMaterial({ color: 0xffe066, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false, side: THREE.DoubleSide })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.032;
  ring.renderOrder = 6;
  group.add(blob, ring);
  // Floating chevron over the ball, drawn over players and the goal frame: when the
  // dribbler's body hides the ball itself, this is what tells you where it is.
  const tip = new THREE.Mesh(
    new THREE.ConeGeometry(0.16, 0.26, 4),
    new THREE.MeshBasicMaterial({ color: 0xff9a2e, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false })
  );
  tip.rotation.x = Math.PI;
  tip.renderOrder = 7;
  tip.position.y = 1.15;
  group.add(tip);
  (parent || scene).add(group);

  function update(ball, speed, time = 0) {
    const lift = Math.min(1, Math.max(0, ball.pos.y - BALL.R) / 2.5);
    group.position.set(ball.pos.x, 0, ball.pos.z);
    blob.scale.setScalar(1 + lift * 0.55);
    blob.material.opacity = 0.5 * (1 - lift * 0.55);
    ring.scale.setScalar(1 + lift * 0.35 + Math.min(0.12, speed * 0.006) * (0.6 + 0.4 * Math.sin(time * 18)));
    ring.material.opacity = Math.min(0.95, 0.62 + speed * 0.012);
    // Chevron hovers above the ball, bobs, and fades out once the ball is airborne.
    const air = Math.min(1, Math.max(0, (ball.pos.y - 0.9) / 1.2));
    tip.position.y = ball.pos.y + 1.0 + 0.07 * Math.sin(time * 4.2);
    tip.material.opacity = 0.92 * (1 - air);
    tip.visible = air < 0.99;
    const ts = 1 + 0.08 * Math.sin(time * 6);
    tip.scale.set(ts, ts, ts);
  }
  function dispose() {
    (parent || scene).remove(group);
    blob.geometry.dispose(); blob.material.dispose();
    ring.geometry.dispose(); ring.material.dispose();
    tip.geometry.dispose(); tip.material.dispose();
  }
  return { group, update, dispose };
}
