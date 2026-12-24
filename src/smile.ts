// Offsets in runner.glb bind space, before the neck and head rotate.
// Both lips follow the same curve so the mouth stays closed.
export const smile = `
  if (uJoy > 0. && position.y > 1.53 && position.z > .08) {
    float x = abs(position.x);
    float y = position.y;
    float face = uJoy * smoothstep(.08, .127, position.z);
    if (_part < .5) {
      float lip = 1. - smoothstep(.005, .032, abs(y - 1.579));
      float corner = smoothstep(.005, .034, x) * (1. - smoothstep(.034, .056, x));
      float cheek = smoothstep(.011, .034, x) * (1. - smoothstep(.039, .065, x))
                  * (1. - smoothstep(.006, .035, abs(y - 1.611)));
      float lid = smoothstep(.012, .024, x) * (1. - smoothstep(.042, .056, x))
                * (1. - smoothstep(.004, .012, abs(y - 1.642)));
      transformed.x += face * sign(position.x) * .007 * lip * corner;
      transformed.y += face * (.014 * lip * corner + .005 * cheek + .0018 * lid);
      transformed.z += face * (-.003 * lip * corner + .002 * cheek);
    }
    // Lift the inner brow together with the skin beneath it.
    if (_part < .5 || _part == 4.) {
      float brow = smoothstep(1.647, 1.656, y) * (1. - smoothstep(1.665, 1.686, y));
      transformed.y += face * .0055 * brow * (1. - smoothstep(.017, .048, x));
    }
  }
`
