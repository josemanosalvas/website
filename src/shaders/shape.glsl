#version 300 es
precision highp float;
layout(location=0) in vec3 point;
layout(location=1) in vec3 normal;
uniform vec3 origin, scale, angle;
uniform highp int finish;
uniform float wave, time, twist, construction;
uniform vec3 morph;
uniform vec3 cursor, lens;
out vec3 n, world, local;

mat2 turn(float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, s, -s, c);
}

vec3 rotate(vec3 p) {
  if (finish == MAT_BRASS) p.xy = turn(angle.z) * p.xy;
  p.yz = turn(angle.x) * p.yz;
  p.xz = turn(angle.y) * p.xz;
  if (finish != MAT_BRASS) p.xy = turn(angle.z) * p.xy;
  return p;
}

void main() {
  local = point;
  vec3 p = point;
  n = normal;
  if (finish == MAT_CONDOR) {
    // The primaries trail the shoulder as the wings sweep back in depth.
    float reach = max(0., abs(p.x) - .065);
    float wrist = smoothstep(.12, .345, reach);
    float spread = morph.x - .43 * wrist * morph.x * (1. - morph.x);
    float sweep = (1. - spread) * (1.11 + .9 * reach);
    p.x -= sign(p.x) * reach * (1. - cos(sweep));
    p.z -= reach * sin(sweep);
    p.y += reach * (.42 * sin(3.14159 * spread) - .52 * (1. - spread));
    p.z += wrist * spread * (.24 * p.y - .036);
    local = normal;
    n = vec3(0, 0, 1);
  } else if (finish == MAT_CLOTH) {
    // The Ecuadorian flag is wider than its pole. Fold the hidden part flat to keep the arms in proportion.
    p.x = max(0., p.x - (1. - morph.x));
    // The hoist stays sewn to the pole. A short ripple travels along
    // the slower fold and grows towards the free edge. Both rewind.
    float x = p.x;
    float gust = cursor.z * smoothstep(.4, .9, cursor.y) * clamp(cursor.x, 0., 1.);
    float t = 7.2 * x + .68 * p.y - wave - .74 * gust;
    float h = 15. * x - 1.42 * p.y - 1.63 * wave;
    vec2 phase = vec2(t, t + .61);
    vec2 amplitude = vec2(.072, .106 + .019 * gust);
    vec2 flutter = vec2(.016, .019);
    vec2 fold = amplitude * sin(phase) + vec2(.047, 0);
    vec2 ripple = flutter * sin(h);
    p.yz += x * (fold + x * ripple) * vec2(1, scale.x);
    // Differentiate the deformed surface in both directions. The
    // longitudinal and transverse slopes use the actual flag dimensions.
    vec2 a = x * amplitude * cos(phase);
    vec2 b = x * x * flutter * cos(h);
    vec2 dx = fold + 7.2 * a + 2. * x * ripple + 15. * b;
    vec2 dy = .68 * a - 1.42 * b;
    n = normalize(cross(vec3(scale.x, scale.y * dx.x, scale.x * dx.y),
                        vec3(0, scale.y * (1. + dy.x), scale.x * dy.y)));
  } else if (finish == MAT_SHADOW) {
    p.xy -= .5;
  } else if (finish == MAT_THREAD) {
    n = vec3(rotate(vec3(normal.xy, 0)).xy, normal.z * 2.);
  } else {
    if (finish == MAT_GOLD) {
      // The rays are plump at their roots and taper towards the sky.
      float taper = .84 - 3.2 * p.y;
      p.xz *= taper;
      n.y += 3.2 * dot(n.xz, p.xz) / (taper * taper);
      n.xz /= taper;
    }
    // The gaps close at .21 and .30, inside the o's fixed .13 and .39 radii.
    if (finish == MAT_BEZEL || finish == MAT_GIMBAL) {
      float r = length(p.xy);
      float shift = r < .16 ? 0. : r < .21 ? .015 : r < .25 ? -.01 :
        r < .30 ? .01 : r < .35 ? -.015 : 0.;
      p.xy += normalize(p.xy) * shift * (1. - morph.x);
    }
    // The ring has a thinner core under the wool and the sun's rays.
    if (morph.y > 0.) p += stroke.o.padding * smoothstep(0., .58, morph.y) * n;
    // Pen, discs and flagpole all finish on the same .286 wide stroke.
    if (morph.z > 0. && length(p.xz) > 0.) {
      float y = origin.y + p.y * scale.y;
      float end = max(0., abs(y - stroke.l.middle) - stroke.l.side);
      float radius = stroke.l.flat + sqrt(max(0., stroke.l.bevel * stroke.l.bevel - end * end));
      p.xz = mix(p.xz, normalize(p.xz) * radius / scale.x, smoothstep(.03, .58, morph.z));
    }
    if (twist != 0. && (finish == MAT_MIRROR || finish == MAT_STRIPES)) {
      // Each horizontal slice turns by a different angle. Correct its normal for the slope.
      mat2 spin = turn(twist * p.y);
      p.xz = spin * p.xz;
      n.xz = spin * n.xz;
      n.y -= twist * (p.x * n.z - p.z * n.x);
    }
    n = normalize(rotate(n / scale));
  }
  world = origin + rotate(p * scale);
  if (finish == MAT_THREAD && gl_VertexID % 3 == 2) {
    // Only the tips move. The first two vertices of every fibre stay sewn into the letter.
    // Comb the tips back into the silhouette as the ink washes across it.
    vec2 bend = -n.xy * .044 * max(smoothstep(.38, .85, construction), smoothstep(985., 1060., time + local.x * 112.));
    // Compress the nap under the finger and fan the surrounding tips
    // outwards. As the smoothed pointer lifts, each tip regains its curl.
    vec2 away = world.xy - cursor.xy;
    float press = cursor.z * exp(-54. * dot(away, away)) * (1. - construction);
    bend += (.61 * away - .016 * n.xy) * press;
    world.z -= .016 * press;
    n.xy += 3. * away * press;
    world.xy += bend;
    local.xy += turn(-angle.z) * bend / scale.xy;
  }
  // Project the same vertices through the loupe on both sides of the cut.
  // The radial map is monotone with unit slope at the rim. Lighting stays in
  // world space, so the glass magnifies the reflection along with the metal.
  vec2 screen = world.xy;
  if (lens.z > 0.) {
    vec2 d = screen - lens.xy;
    float r = min(1., length(d) / .416);
    float k = 2.4 * lens.z * (1. - r);
    screen += d * k * (1. - r) / (1. + k * r);
  }
  gl_Position = vec4(screen.x / 1.6, (screen.y - .61) / .76, -world.z, 1.);
}
