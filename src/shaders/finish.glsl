#version 300 es
precision highp float;
in vec3 n, world, local;
uniform highp int finish;
uniform highp int dye;
uniform mat3 toLocal;
uniform vec4 neighbour;
uniform bool swiss, normals;
uniform float wheelRadius, construction, time, coverage;
uniform vec3 ink, hands, scale, origin, angle;
uniform vec3 cursor, morph;
uniform sampler2D inscription, arms;
out vec4 color;
// The studio as this surface reflects it. Sampled once, so the driver compiles it once.
vec3 room;

float light(vec3 ray, vec3 source, float focus) {
  return pow(max(dot(ray, normalize(source)), 0.), focus);
}

float band(float x, float low, float high, float blur) {
  return smoothstep(low - blur, low + blur, x) * (1. - smoothstep(high - blur, high + blur, x));
}

// A photographic sweep, black flags on both sides and long strip lights in the ceiling.
vec3 studio(vec3 ray) {
  float x = ray.x, y = ray.y + .21 * x + .085 * sin(5. * x + world.y * 4.) - world.y * .11;
  y += .06 * sin(world.y * 7. + 4. * ray.z);
  float floorLight = smoothstep(-.72, -.15, y);
  vec3 c = mix(vec3(.98, .96, .91), vec3(.21, .22, .25), floorLight);
  c = mix(c, vec3(.075, .076, .08), smoothstep(-.23, -.05, y));
  c = mix(c, vec3(.68, .74, .82), smoothstep(.02, .75, y));
  c = mix(c, vec3(.98), band(y, .33, .58, .08));
  c *= 1. - .88 * band(x - .18 * ray.z, .61, .88, .075) * band(y, -.74, .55, .22);
  c = mix(c, vec3(.98), band(x + .16 * y, -.81, -.56, .06) * smoothstep(-.65, .15, y));
  c = mix(c, vec3(.32, .34, .38), smoothstep(.84, 1., ray.y));
  c += .24 * band(y + .44 * x, -.38, -.32, .035);
  c += .16 * band(x + .13 * sin(world.y * 5.), -.4, -.28, .08);
  c *= 1. - .68 * band(x, -.96, -.77, .08) * smoothstep(-.25, .65, y);
  // Cool the ceiling at night. Keep the two strip lights bright.
  if (ink.r > .5) c *= mix(vec3(.46, .58, .85), vec3(.89, .94, 1.), smoothstep(.3, .93, c.g));
  return c;
}

// Only rays close to the neighbouring stroke need work. Sample across
// its diameter in its own coordinates, keeping the hole and the stem.
vec3 reflectedLetter(vec3 ray, vec3 base) {
  if (neighbour.w == 0.) return base;
  vec3 d = normalize(toLocal * ray);
  vec3 p = toLocal * (world - neighbour.xyz);
  float along = -dot(p, d);
  p += along * d;
  if (along < 0. || dot(p, p) > .36) return base;
  bool bowl = swiss && dye == MAT_FELT;
  float gap = 1.;
  for (int i = -3; i <= 3; i++) {
    vec3 q = p + d * (.115 * float(i));
    float ring = length(q.xy - vec2(bowl ? stroke.a.centre : 0., 0.)) - (bowl ? stroke.a.ring : stroke.o.ring);
    if (dye == MAT_DIAL) ring = max(0., ring);
    gap = min(gap, ring * ring + q.z * q.z);
    if (bowl) {
      vec3 stem = vec3(q.x - stroke.a.stem, max(0., abs(q.y) - stroke.a.height), q.z);
      gap = min(gap, dot(stem, stem));
    }
  }
  float blur = min(.13, .028 + .093 * along);
  float weight = 1. - smoothstep(stroke.o.radius - blur, stroke.o.radius + blur, sqrt(gap));
  vec3 paint = bowl ? vec3(.97, .055, .065) : dye == MAT_FELT || dye == MAT_YELLOW ?
    vec3(1., .66, .025) : vec3(.63, .76, .94);
  return mix(base, paint * (.69 + .21 * p.y + .33 * base), .84 * weight * neighbour.w * smoothstep(0., .16, along));
}

// Fine waviness in the clear coat only disturbs the reflected light.
// Fade it out once the ripples project to less than a few pixels.
vec3 waviness(vec3 ray) {
  vec3 q = local * 336.;
  float resolved = 1. - smoothstep(.8, 2.3, length(fwidth(q)));
  vec3 ripple = sin(q + 1.45 * sin(1.17 * q.zxy));
  return normalize(ray + .012 * resolved * ripple);
}

vec3 pigment(vec3 normal, vec3 ray, vec3 base) {
  float key = dot(normal, normalize(vec3(-.44, .77, .58)));
  float soft = .46 + .45 * key + .16 * max(-normal.y, 0.);
  vec3 body = base * soft;
  body += base * .19 * smoothstep(.34, 1., normal.z);
  // Light wrapping from the paper, a cool edge from the opposite strip.
  body += mix(vec3(.29, .145, .08), vec3(.10, .055, .16), ink.r) * max(0., -normal.y);
  body += vec3(.22, .29, .44) * pow(1. - abs(normal.z), 4.) * smoothstep(.2, .9, normal.x);
  body += vec3(.14, .08, .06) * pow(max(0., key), 3.);
  float rim = pow(clamp(1. - normal.z, 0., 1.), 4.);
  body += (.061 + .28 * rim) * room;
  body += .075 * band(ray.y - .18 * ray.x, .08, .43, .14) * max(ray.z, 0.);
  body += vec3(.12, .065, .09) * (1. - normal.z);
  float window = band(ray.x + .23 * ray.y, -.87, -.3, .1) * band(ray.y, .38, .63, .095);
  body += .29 * window * smoothstep(-.2, .45, ray.z);
  body += .74 * light(ray, vec3(-.45, .53, .73), 180.) + .23 * light(ray, vec3(.64, .73, .24), 36.);
  body += .48 * light(ray, vec3(.87, .19, -.37), 75.) + .08 * light(ray, vec3(-.1, -.65, .73), 18.);
  body += .19 * band(ray.x + .18 * ray.y, .76, .81, .04) * smoothstep(-.6, .5, ray.y);
  // Roll off only the highlights so the strip lights keep their shape.
  vec3 high = max(body - .84, 0.);
  return min(body, .84) + high / (1. + 5. * high);
}

float grid(float v) {
  return 1. - smoothstep(0., fwidth(v) * 1.15, abs(fract(v + .5) - .5));
}

vec3 steel() {
  return .18 + .83 * room * vec3(.95, .98, 1.);
}

// Brush lines follow the part, not the camera. Filter the fine pass as
// each groove becomes smaller than a pixel on a moving or distant surface.
vec3 aluminium(vec3 ray, float across) {
  float pitch = fwidth(across);
  float grain = .025 * sin(503. * across + 1.5 * sin(171. * across)) * (1. - smoothstep(.002, .005, pitch))
              + .034 * sin(957. * across + 1.4 * cos(261. * across)) * (1. - smoothstep(.001, .0027, pitch));
  float axis = ray.x + .18 * ray.y;
  float sweep = .20 * band(axis, -.51, -.03, .27) + .12 * band(axis, .54, .66, .11);
  vec3 base = vec3(.32, .344, .375) + .51 * room + sweep;
  return base + grain * (.62 + 2.4 * sweep);
}

// Distances along and across the hand keep the ends square at every angle.
float hand(vec2 p, float heading, float reach, float tail, float width, float aa) {
  vec2 axis = vec2(sin(heading), cos(heading));
  float along = dot(p, axis);
  float across = abs(dot(p, vec2(axis.y, -axis.x)));
  return band(along, -tail, reach, aa) * (1. - smoothstep(width - aa, width + aa, across));
}

vec3 dial(vec3 ray) {
  vec2 p = local.xy;
  float r = length(p), a = atan(p.x, p.y);
  // At full aperture the dial has the same 1:3 radii as the SVG o.
  if (r < (.386 / 3.) * morph.x) discard;
  if (r > .338 || local.z < 0.) {
    vec3 rim = mix(aluminium(ray, r), vec3(.94, .94, .93), .34);
    return rim * (.72 + .28 * smoothstep(.338, .354, r)) + .08 * cos(2. * a + 1.);
  }
  float aa = clamp(fwidth(r) * .64, .0008, .008);
  vec3 face = vec3(.99, .988, .982);
  vec3 print = vec3(.047, .051, .056), red = vec3(.81, .065, .083);
  face *= 1. - (.19 + .09 * p.y) * smoothstep(.302, .34, r);
  // Rectangular indices. The four cardinal marks extend right up to the rim.
  float minute = r * abs(sin(30. * a)) / 30.;
  float hour = r * abs(sin(6. * a)) / 6.;
  float marks = (1. - smoothstep(.004 - aa, .004 + aa, minute)) * band(r, .286, .309, aa);
  float end = abs(sin(2. * a)) < .18 ? .334 : .309;
  float hours = (1. - smoothstep(.011 - aa, .011 + aa, hour)) * band(r, .237, end, aa);
  face = mix(face, print, max(marks, hours));
  vec2 uv = (p - vec2(0., .144)) / vec2(.207, -.069) + .5;
  if (max(abs(uv.x - .5), abs(uv.y - .5)) < .5) face *= texture(inscription, uv).rgb;
  vec2 offset = p - vec2(.007, -.010);
  float shadow = max(hand(offset, hands.x, .203, .074, .021, .007), hand(offset, hands.y, .29, .065, .017, .006));
  face *= 1. - .19 * shadow;
  float black = max(hand(p, hands.x, .203, .074, .021, aa), hand(p, hands.y, .29, .065, .017, aa));
  face = mix(face, print, black);
  vec2 tip = .202 * vec2(sin(hands.z), cos(hands.z));
  float disc = 1. - smoothstep(.029 - aa, .029 + aa, length(p - tip));
  float seconds = max(hand(p, hands.z, .202, .102, .0046, aa), disc);
  face = mix(face, red, seconds);
  face = mix(face, red + .13 * room, 1. - smoothstep(.012 - aa, .012 + aa, r));
  float glass = band(p.y + .42 * p.x + .10 * ray.x, .025, .19, .017);
  return face + .024 * room + .038 * glass;
}

// Two lines of tiny 3 by 5 lettering stamped above the clip.
float swissMade(vec2 p) {
  const int glyphs[9] = int[9](31183, 24429, 29847, 31183, 31183, 23549, 23530, 15211, 29391);
  vec2 q = vec2(p.x / .0036, -p.y / .0038);
  float border = abs(max(abs(q.x) - 10.5, abs(q.y) - 6.9));
  bool lower = q.y > 0.;
  q += lower ? vec2(7.5, -.5) : vec2(9.5, 5.5);
  float stamp = 1. - smoothstep(.19, .55, border);
  if (q.x < 0. || q.y < 0. || q.x >= (lower ? 16. : 20.) || q.y >= 5.) return stamp;
  int col = int(q.x) % 4;
  int glyph = glyphs[int(q.x / 4.) + (lower ? 5 : 0)];
  return col < 3 ? max(stamp, float((glyph >> (int(q.y) * 3 + col)) & 1)) : stamp;
}

vec3 pen(vec3 N, vec3 c) {
  float h = local.y;
  if (h <= -.472 || h > .457) return steel() + .14 * N.y;
  if (local.z > .068) {
    float shade = band(h, .04, .362, .012) * (1. - smoothstep(.013, .042, abs(local.x - .012)));
    c *= 1. - .34 * shade * (1. - smoothstep(0., .21, construction));
    if (h > .38) {
      float print = swissMade(vec2(local.x, h - .416));
      c = mix(c, vec3(1., .97, .85), .83 * print * (1. - smoothstep(.0, .34, construction)));
    }
  }
  return c;
}

// The watch hands give way to the hour and the position of the sun or moon.
vec3 andean(vec3 N, vec3 ray) {
  float noon = sin(3.14159 * hands.x), x = local.x, y = local.y;
  float day = smoothstep(0., .82, noon);
  // Night runs from 1 to 2. andes.js repeats .44 and where the sun waits below the range.
  float hour = min(hands.x, 2. - hands.x), dark = band(hands.x, 1.06, 1.94, .06);
  bool moon = abs(hands.x - 1.5) < .44;
  vec2 sol = moon ? vec2(sign(1.5 - hands.x) * 1.025, .32) : hands.yz;
  vec3 brass = vec3(1., .67, .21) * (.25 + .91 * steel() + .23 * N.y);
  if (morph.x == 1.) {
    vec3 gold = mix(vec3(1.25, .30, .05), vec3(1.12, .81, .04), day);
    if (moon) gold = vec3(.82, .88, 1.) * (1. - .11 * smoothstep(.5, 1.3, sin(5. * N.x + 3. * N.y) + sin(6. * N.y - 2. * N.x + 2.)));
    vec3 sun = gold * (.92 + .17 * N.y - .14 * N.x) + .11 * room;
    sun += .52 * light(ray, vec3(-.36, .7, .65), 14.);
    return mix(brass, sun, smoothstep(.17, .52, N.z));
  }
  vec3 c;
  float aa = clamp(fwidth(y), .001, .012);
  if (morph.x == 0.) {
    vec3 horizon = mix(vec3(1., .53, .33), vec3(1., .29, .09), hour);
    vec3 zenith = mix(vec3(.09, .14, .44), vec3(.18, .04, .22), hour);
    float height = smoothstep(.51, 1.25, y + .052 * x * x);
    c = mix(mix(horizon, zenith, height), mix(vec3(1., .91, .60), vec3(.01, .19, .65), height), day);
    c += vec3(0., .22, .31) * day * sin(height * 3.14);
    vec2 d = local.xy - sol;
    float rays = cos(24. * atan(d.y, d.x));
    c += vec3(1., .68, .15) * exp(-9. * dot(d, d)) * (.54 + .064 * rays);
    if (dark > 0.) {
      // Stars come out with the dark. The moon lays a pale halo over them.
      vec2 cell = 34. * local.xy;
      float star = fract(sin(dot(floor(cell), vec2(12.99, 78.23))) * 43758.5);
      vec3 deep = mix(vec3(.10, .19, .46), vec3(.012, .028, .13), height);
      deep += dark * height * smoothstep(.88, 1., star) *
        (1. - smoothstep(0., .22, length(fract(cell) - .3 - .4 * fract(star * vec2(7., 13.)))));
      d = local.xy - hands.yz;
      if (moon) deep += vec3(.22, .31, .52) * exp(-9. * dot(d, d));
      c = mix(c, deep, dark);
    }
    float edge = 1. - length(vec2(x / 1.35, (y - .51) / .725));
    c *= .65 + .35 * smoothstep(0., .17, edge);
    c = mix(c, brass, .7 * band(edge, .034, .041, aa));
  } else if (morph.x == .25) {
    // Snow collects in the gullies radiating from the summit.
    float ridge = x + .39 + .04 * sin(11. * y) + .02 * sin(24. * y + 2.);
    float a = atan(x + .39, 1.14 - y);
    float fold = sin(23. * a + 2. * y) + .42 * sin(47. * a - 5. * y);
    float slope = smoothstep(-.01, .01, ridge) + .21 * fold + .07 * sin(71. * a - 3. * y);
    float snow = y - .835 + .35 * min(abs(ridge), .45) + .056 * fold + .025 * sin(64. * a);
    vec3 rock = mix(vec3(.045, .095, .32), vec3(.11, .38, .68), slope);
    vec3 ice = mix(vec3(.46, .72, .97), vec3(1., .99, .95), slope);
    c = mix(rock, ice, smoothstep(-aa, aa, snow));
    c += vec3(.40, .59, .67) * (1. - smoothstep(.39, .72, y)) * .58;
  } else if (morph.x == .5) {
    float fold = .55 + .21 * sin(9. * x - 16. * y) + .22 * cos(14. * y + 6. * x);
    c = mix(vec3(.005, .17, .32), vec3(.04, .58, .52), fold);
    float hill = .305 + .145 * abs(x) + .05 * cos(8. * x);
    c = mix(c, vec3(.005, .25, .20) * (.57 + fold), smoothstep(-aa, aa, hill - y));
    float wing = x - (.78 - .24 * (2. * hour - 1.));
    c *= 1. - .48 * exp(-32. * wing * wing - 560. * pow(abs(y - .45 - .26 * abs(wing)), 2.));
  } else {
    // A wider channel in each bend, with the sky reflected between the banks.
    float depth = max(0., .342 - y);
    float bend = .13 + (.025 + .74 * depth) * sin(29. * depth);
    float bank = abs(x - bend) - .015 - .53 * depth;
    float glint = sin(326. * y + 1.5 * sin(31. * x + hour * 9.));
    vec3 water = mix(vec3(.018, .32, .76), vec3(.14, .87, .98), 1. - smoothstep(.01, .32, depth));
    water += vec3(.91, .81, .54) * smoothstep(.55, 1., glint) * exp(-124. * pow(abs(x - .29 * hands.y), 2.));
    float field = y + .024 * cos(12. * x) + .065 * sin(5. * x) - .072 * x * x;
    vec3 green = mix(vec3(.005, .27, .25), vec3(.49, .77, .12), smoothstep(.015, .365, field));
    green *= .97 + .08 * sin(32. * field) - .11 * smoothstep(.80, .95, sin(114. * field));
    c = mix(water, green, smoothstep(-aa, aa, bank));
    c = mix(c, vec3(1., .856, .51), .8 * band(bank, -.01, .006, aa));
  }
  if (morph.x > 0.) {
    float glow = exp(-1.6 * abs(x - sol.x));
    vec3 warm = mix(vec3(.94, .39, .42), vec3(.91, .31, .038), hour), paint = c;
    c = mix(c * vec3(.53, .43, .66) + warm * glow * (.4 + .54 * y), c, day);
    // Moonlight is strongest below the moon and climbs with it.
    if (dark > 0.) c = mix(c, paint * (vec3(.13, .21, .46) + vec3(.30, .36, .38) *
      (moon ? exp(-1.6 * abs(x - hands.y)) * smoothstep(.32, .8, hands.z) : 0.)), dark);
  }
  // A narrow strip of light bends across the convex varnish as the plates tilt.
  float strip = x + .43 * y + .82 * ray.x + .12 * sin(4. * y);
  c += .038 * room + .076 * band(strip, -.66, -.51, .067);
  c *= .65 + .35 * smoothstep(.91, .98, N.z);
  return mix(brass, c, smoothstep(.72, .89, N.z));
}

// Chimborazo and the Guayas under a domed enamel surface. The foreground
// moves further than the snow line as the viewer tilts the medallion.
vec3 landscape(vec3 ray) {
  vec2 p = local.xy / .105;
  float r = length(p), aa = clamp(fwidth(r), .006, .058);
  float view = .34 * angle.y + .10 * cursor.z * clamp(cursor.x - origin.x, -.45, .45);
  float x = p.x + .08 + view, y = p.y;
  vec3 sky = mix(vec3(1., .78, .35), vec3(.055, .42, .89), smoothstep(-.21, .88, y));
  float sun = length(p - vec2(.38 - .42 * view, .41));
  vec3 c = mix(sky, vec3(1., .86, .29), 1. - smoothstep(.16 - aa, .16 + aa, sun));
  float peak = .461 - .31 * abs(x) - .48 * max(abs(x) - .21, 0.) + .026 * sin(17. * x);
  float ridge = x + .39 * y + .032 * sin(15. * y);
  float snow = y - .035 - .065 * sin(14. * ridge) + .12 * abs(x);
  vec3 ice = mix(vec3(.59, .8, 1.), vec3(1.), smoothstep(-aa, aa, ridge));
  vec3 rock = mix(vec3(.078, .18, .44), vec3(.24, .45, .69), smoothstep(-aa, aa, ridge));
  c = mix(c, mix(rock, ice, smoothstep(-aa, aa, snow)), smoothstep(-aa, aa, peak - y));
  float field = -.28 + .29 * abs(p.x + 1.45 * view) + .045 * sin(6. * x);
  c = mix(c, vec3(.026, .45, .40), smoothstep(-aa, aa, field - y));
  float depth = max(0., -.255 - y);
  float bend = (.035 + .35 * depth) * sin(11. * depth) - 1.7 * view;
  float bank = abs(p.x - bend) - .026 - .28 * depth;
  vec3 water = mix(vec3(.23, .75, .98), vec3(1., .94, .69), smoothstep(-.075, -.018, bank));
  vec3 green = mix(vec3(.02, .20, .22), vec3(.29, .63, .26), smoothstep(-.2, .85, p.x));
  c = mix(c, mix(water, green, smoothstep(-aa, aa, bank)), smoothstep(-aa, aa, -.272 - y));
  c *= 1. - .36 * smoothstep(.75, .94, r);
  c += .058 * room + .27 * light(ray, vec3(-.36, .6, .73), 35.);
  vec3 rim = vec3(1., .68, .16) * (.55 + .94 * steel());
  return mix(c, rim, smoothstep(.91 - aa, .91 + aa, r));
}

// The case carries the same jm monogram as the header, cut into striped enamel.
float monogram(vec2 p) {
  // Work in the 58 by 40 coordinate system of the header.
  p = vec2(188., -188.) * p + vec2(27.5, 22.);
  float dotJ = length(p - vec2(9., 5.)) - 4.7;
  vec2 q = p - vec2(2., 29.);
  float j = length(vec2(max(q.x, 0.), max(q.y, 0.))) - 11.;
  j = max(j, 3.6 - length(vec2(max(q.x - 1.1, 0.), max(q.y, 0.))));
  j = max(j, max(-p.x, 12. - p.y));
  float m = max(abs(p.x - 20.) - 4., abs(p.y - 22.) - 10.);
  for (int i = 0; i < 2; i++) {
    vec2 d = p - vec2(28. + 14.7 * float(i), 21.);
    float arch = length(vec2(d.x * .87, min(d.y, 0.))) - 10.;
    m = min(m, max(arch, p.y - 32.));
  }
  for (int i = 0; i < 2; i++) {
    vec2 d = p - vec2(27.5 + 14.8 * float(i), 21.);
    m = max(m, 3.3 - length(vec2(d.x, min(d.y, 0.))));
  }
  return min(min(j, dotJ), m);
}

vec3 movement(vec3 ray) {
  vec2 p = local.xy;
  float r = length(p), a = atan(p.y, p.x);
  float pitch = fwidth(r);
  vec3 metal = steel();
  vec3 gold = vec3(1., .71, .32) * (.34 + .89 * metal);
  if (finish == MAT_BEARING) {
    if (local.z < -.013) return gold;
    if (r > .019) return mix(gold, metal, step(.026, r));
    if (r < .006) return metal;
    return vec3(.64, .015, .094) * (.45 + 1.6 * metal.r) + light(ray, vec3(.41, .72, .57), 16.);
  }
  if (finish == MAT_BRASS) {
    float outer = wheelRadius;
    // A broad reflection stays under the lamp as the spokes rotate.
    float shine = abs(cos(a + angle.z + .48 + .24 * ray.x));
    vec3 c = vec3(.46, .21, .066) + gold * (.12 + .64 * shine);
    c += .48 * pow(shine, 9.) * vec3(1., .94, .63) +
      .042 * sin(1040. * r) * (1. - smoothstep(.001, .003, pitch));
    c *= 1. - .31 * band(r, outer - .018, outer - .015, .001);
    if (local.z < .0109) return gold * (.22 + .84 * metal);
    return mix(c, vec3(1., .92, .65), .9 * smoothstep(.018, .022, outer - r));
  }
  bool lid = finish == MAT_CASE;
  float rim = lid ? .318 : .317;
  if (r >= rim || local.z < 0.) {
    if (r > .377) return metal * (.72 + .26 * cos(144. * a));
    if (lid ? r < .331 || (r > .353 && r < .36) : r < .326) return gold;
    return metal * (.91 + .12 * sin(700. * r) * (1. - smoothstep(.002, .0045, pitch)));
  }
  float aa = clamp(pitch, .001, .009);
  vec3 blue = vec3(.045, .111, .255);
  vec3 c = blue * (.73 + .34 * cos(a * 2. - .86) + .26 * cos(a * 4. + 1.4));
  c += .034 * metal + .012 * sin(320. * r);
  if (lid) {
    float stripe = fract(17. * (p.x + .31 * p.y));
    c += vec3(.035, .081, .15) * stripe;
    float mark = monogram(p);
    vec3 inlay = vec3(1., .79, .43) * (.85 + .23 * cos(19. * p.y - 2. + 13. * p.x));
    c = mix(c, inlay, 1. - smoothstep(-.54, .54, mark));
    c = mix(c, gold, band(r, .203, .208, aa) + band(r, .294, .298, aa));
    c *= 1. - .48 * band(r, .209, .293, aa);
  } else {
    c *= .51;
    c += .11 * band(r, .26, .304, .004);
    c += .07 * sin(90. * a) * smoothstep(.26, .31, r);
  }
  float angle = lid ? mod(a + .524, 1.0472) - .524 : mod(a - .524, 2.0944) - 1.0472;
  vec2 screw = r * vec2(cos(angle), sin(angle)) - vec2(.278, 0.);
  float d = length(screw);
  if (d < .027) {
    c = d < .023 ? metal * (.84 + 14. * screw.y) : vec3(.024);
    if (d > .019 && d < .023) c = vec3(.65 - 17. * screw.y);
    if (abs(screw.y + .55 * screw.x) < .003 && d < .022) c = vec3(.054);
  }
  return c * (1. - .54 * smoothstep(.30, .319, r));
}

// Interior distance once the model is aligned with its SVG. For inflated
// strokes z² = 2rd - d², so dividing by the largest diameter gives a
// conservative inset, including at the rounded joins.
float inset() {
  if (morph.z > 0.) {
    vec2 p = abs(world.xy - vec2(stroke.l.x, stroke.l.middle)) - vec2(stroke.l.flat, stroke.l.side);
    return stroke.l.bevel - length(max(p, 0.));
  }
  if (morph.y > 0. || finish == MAT_DIAL || finish == MAT_BEZEL || finish == MAT_GIMBAL)
    return stroke.o.radius - abs(length(world.xy - vec2(stroke.o.x, stroke.o.y)) - stroke.o.ring);
  // At the four inside corners, the H has two overlapping strokes.
  if (origin.x < -.5 && !swiss) {
    vec2 p = abs(local.xy);
    float leg = stroke.H.radius - length(vec2(p.x - stroke.H.span, max(p.y - stroke.H.height, 0.)));
    float bar = stroke.H.barRadius - length(vec2(max(p.x - stroke.H.span, 0.), local.y - stroke.H.bar));
    return max(leg, bar);
  }
  if (finish == MAT_THREAD) return 0.;
  return local.z * local.z / .35;
}

void main() {
  if (finish < 0) {
    float lit = .8 + .2 * n.z + .115 * n.y - .06 * n.x;
    vec3 face = swiss ? vec3(.09, .14, .21) : vec3(.91, .94, .98);
    vec3 line = swiss ? vec3(.45, .72, .97) : vec3(.13, .30, .51);
    color = vec4(mix(face, line, construction) * lit, 1.);
    return;
  }
  // Derivatives need the neighbouring fragments, including those the dial discards.
  float px = fwidth(world.y);
  if (finish == MAT_SHADOW) {
    vec2 p = (local.xy - .5) * 2.;
    // The penumbra spreads with lift. The a touches the paper twice,
    // first under the bowl and then under the foot of the upright.
    float lift = smoothstep(.145, .343, scale.y);
    float broad = exp(-4.1 * p.x * p.x - 3.6 * p.y * p.y);
    float core = exp(-11. * p.x * p.x);
    if (morph.x > 0.) {
      vec2 d = (world.x - origin.x) - vec2(stroke.a.centre, stroke.a.stem);
      core = .74 * exp(-42. * d.x * d.x) + exp(-99. * d.y * d.y);
    }
    core *= exp(-mix(34., 9., lift) * p.y * p.y);
    float shadow = (.17 * broad + .48 * core * (1. - lift)) * (1. - construction);
    shadow *= 1. - smoothstep(1.46, 1.6, abs(world.x));
    vec3 tint = vec3(.12, .072, .046);
    if (ink.r > .5) {
      vec3 pool = origin.x < -.5 ? vec3(.26, .36, .58) : origin.x < .23 ?
        vec3(.35, .39, .55) : origin.x < .65 ? vec3(.16, .23, .58) : vec3(.54, .15, .21);
      float glow = .27 * exp(-3.6 * dot(p, p)) * (1. - construction) * (1. - shadow);
      color = vec4(pool * glow, min(1., 1.35 * shadow + glow));
      return;
    }
    color = vec4(tint * shadow, shadow);
    return;
  }
  // Once the wool settles, no strand can cross the registered outline.
  if (finish == MAT_THREAD && construction > .2) {
    float edge = abs(length(local.xy) - stroke.o.ring) - stroke.o.radius;
    if (swiss) {
      float bowl = abs(length(local.xy - vec2(stroke.a.centre, 0.)) - stroke.a.ring) - stroke.a.radius;
      float stem = length(vec2(local.x - stroke.a.stem, max(0., abs(local.y) - stroke.a.height))) - stroke.a.stemRadius;
      edge = min(bowl, stem);
    }
    if (edge > .06 * (1. - smoothstep(.2, .61, construction))) discard;
  }
  vec2 delta = cursor.xy - world.xy;
  if (normals) {
    vec3 normal = n;
    if (finish == MAT_THREAD) normal.z = sqrt(max(0., 1. - dot(n.xy, n.xy))) * sign(local.z);
    color = vec4(.5 + .5 * normalize(normal), 1.);
    return;
  }
  // The condor is cut in flat facets. Everything else is smooth.
  vec3 N = normalize(finish == MAT_CONDOR ? cross(dFdx(world), dFdy(world)) : n);
  float follow = cursor.z * .16 * exp(-2. * dot(delta, delta));
  vec3 eye = normalize(vec3(vec2(-world.x * .12, .12 - world.y * .12) + follow * delta, 1.));
  vec3 ray = reflect(-eye, N);
  vec3 red = vec3(.99, .044, .02);
  vec3 c;
  // Choose the paint first. All the lacquered parts then share one coat and one reflection.
  bool coat = true;
  if (finish == MAT_LACQUER || finish == MAT_RED) c = red;
  else if (finish == MAT_COBALT || finish == MAT_BLUE) c = vec3(.012, .19, .94);
  else if (finish == MAT_YELLOW) c = vec3(1.1, .56 + .19 * N.y, .002);
  else if (finish == MAT_PEN) {
    c = vec3(.94, .026, .047);
    coat = local.y > -.472 && local.y <= .457;
  } else if (finish == MAT_ROTOR) {
    // Three ivory inlays reveal the flywheel's spin, even when seen side-on.
    float theta = atan(local.z, local.x) + .014 * time - .57 * angle.x + .65 * angle.y;
    float h = abs(local.y);
    float stripe = smoothstep(.91, .97, cos(3. * theta)) * (1. - smoothstep(.028, .032, h));
    c = mix(red, vec3(1., .95, .88), stripe);
    coat = h <= .055;
  } else if (finish == MAT_STRIPES) {
    float wrap = 39. * local.y + 12. * local.x + 14. * local.z + time * .016;
    c = mix(red, vec3(1., .94, .91), smoothstep(.22, .32, sin(wrap)));
  } else coat = false;
  if (coat) ray = waviness(ray);
  if (finish != MAT_FELT && finish != MAT_THREAD && finish != MAT_CLOTH && (finish != MAT_RIBBED || swiss))
    room = studio(ray);
  if (coat) c = pigment(N, ray, c);
  if (finish == MAT_CONDOR) {
    c = local * (.72 + .32 * N.z + .21 * N.y - .12 * N.x);
    c += .084 * room + .13 * light(ray, vec3(-.36, .75, .58), 17.);
    if (ink.r > .5) c += vec3(.22, .29, .44) * (.24 + .60 * abs(N.y) + .29 * abs(N.x));
    c += vec3(.38, .27, .135) * pow(1. - abs(N.z), 3.);
  } else if (finish == MAT_ANDES) {
    c = andean(N, ray);
  } else if (finish >= MAT_CASE) {
    c = movement(ray);
  } else if (finish == MAT_CHROME || finish == MAT_MIRROR) {
    vec3 clay = (swiss ? vec3(1., .58, .55) : vec3(.42, .73, 1.)) * (.79 + .22 * N.y - .13 * N.x);
    float polish = smoothstep(214., 282., time - local.x * 90.);
    c = mix(clay, reflectedLetter(ray, room), polish);
    c = mix(c, vec3(.96), .36 * pow(1. - abs(dot(N, eye)), 4.));
  } else if (finish == MAT_FELT || finish == MAT_THREAD) {
    float diffuse = clamp(.71 + .27 * n.y - .14 * n.x, 0., 1.);
    float depth = smoothstep(.11, .34, length(local.xy));
    c = mix(vec3(.67, .265, .003), vec3(1.36, 1.01, .043), diffuse * (.34 + .66 * depth));
    c += .16 * pow(max(n.y, 0.), 3.);
    if (finish == MAT_THREAD) c *= n.z;
    if (swiss) c = vec3(c.g * .87 + .16, c.g * c.g * .13, c.b * .36 + c.g * .065);
    c *= 1. - .19 * cursor.z * exp(-72. * dot(delta, delta)) * (1. - construction);
  } else if (finish == MAT_RIBBED) {
    float ridges = local.y * 226.;
    vec3 rib = normalize(N + vec3(0, .56 * sin(ridges), 0));
    vec3 base = swiss ? aluminium(ray, local.y) : vec3(.028, .24, .98);
    c = base * (.66 + .3 * rib.y + .22 * rib.z - .2 * rib.x);
    c *= .91 + .09 * cos(ridges);
    c += .55 * light(reflect(-eye, rib), vec3(-.68, .57, .42), 14.) + .15 * pow(abs(N.x), 6.);
  } else if (finish == MAT_BEZEL || finish == MAT_GIMBAL) {
    float r = length(local.xy);
    float a = atan(local.y, local.x);
    float face = smoothstep(.032, .036, abs(local.z));
    float shine = abs(cos(a - .71));
    float grain = .027 * cos(960. * r) * (1. - smoothstep(.001, .003, fwidth(r)));
    vec3 metal = steel();
    vec3 brushed = vec3(.23, .25, .29) + .48 * pow(shine, 4.) + .27 * pow(abs(sin(a - .71)), 9.);
    brushed += .35 * metal + grain + .09 * N.y;
    c = mix(metal * 1.14, brushed, face);
    if (finish == MAT_BEZEL) {
      float tick = a * 60. / 6.283185;
      float bold = 1. - smoothstep(.11, .19, abs(fract(tick / 5. + .5) - .5));
      float line = band(r, .333, .344 + .018 * bold, .001);
      float mark = 1. - smoothstep(.045 + .04 * bold, .10 + .04 * bold, abs(fract(tick + .5) - .5));
      c = mix(c, vec3(.042, .055, .09), line * mark * face);
      c = mix(c, red, face * band(r, .331, .375, .0015) * (1. - smoothstep(.033, .046, abs(sin(2. * a)))));
      c *= 1. - .48 * band(r, .369, .371, .0015);
    } else if (r > .21) {
      c = vec3(1.25, .78, .23) * (.19 + c) + .16 * metal * metal;
    } else {
      c *= vec3(.66, .78, .98);
    }
  } else if (finish == MAT_ROTOR) {
    if (!coat) c = steel();
  } else if (finish == MAT_BLUE) {
    float ripple = 46. * local.y + 3.6 * sin(5. * local.x - time * .008) + 15. * local.z;
    c += vec3(.16, .38, .48) * smoothstep(.84, .99, sin(ripple));
  } else if (finish == MAT_GOLD) {
    vec3 metal = steel();
    c = vec3(1.32, .76, .075) * (.48 + .25 * N.y + .62 * metal) + .1 * metal;
  } else if (finish == MAT_LANDSCAPE) {
    c = landscape(ray);
  } else if (finish == MAT_PEN) {
    c = pen(N, c);
  } else if (finish == MAT_DIAL) {
    c = dial(ray);
  } else if (finish == MAT_STEEL) {
    c = morph.z > 0. || scale.y < .16 ? aluminium(ray, local.y * scale.y) : steel();
  } else if (finish == MAT_PEARL) {
    vec3 pearl = .6 + .4 * cos(4. * ray.y + 1.8 * ray.x + vec3(.2, 2., 4.));
    c = mix(room, pearl, .40) + .115;
    c += vec3(.35, .18, .08) * pow(1. - abs(dot(N, eye)), 3.);
  } else if (finish == MAT_CLOTH) {
    if (swiss) {
      // Swiss flag, 32-unit grid. Each bar spans 20 units and is 6 wide.
      vec2 uv = abs(local.xy - .5) * 32.;
      float d = max(min(uv.x, uv.y) - 3., max(uv.x, uv.y) - 10.);
      float aa = max(.001, .5 * fwidth(d));
      float white = 1. - smoothstep(-aa, aa, d);
      c = vec3(1., white, white);
    } else {
      c = (local.y > .5 ? vec3(255, 221, 0) : local.y > .25 ? vec3(3, 78, 162) : vec3(237, 28, 36)) / 255.;
      // The arms occupy 400 × 480 in the 1440 × 960 flag. The transparent
      // border lets the same texture filter cleanly as the cloth folds.
      vec2 q = (local.xy - .5) * vec2(3., -1. / .6);
      vec4 print = texture(arms, q + .5);
      if (max(abs(q.x), abs(q.y)) < .5) c = c * (1. - print.a) + print.rgb;
    }
    // Warp and weft fade out before the threads become subpixel.
    vec2 pitch = fwidth(local.xy);
    float thread = 1. - smoothstep(.004, .009, max(pitch.x, pitch.y));
    float weave = .033 * thread * sin(310. * local.y) * cos(365. * local.x);
    float hem = min(1. - local.x, .5 - abs(local.y - .5));
    float aa = max(.002, fwidth(hem));
    float seam = band(hem, .012, .019, aa);
    float fold = .78 + .16 * N.z - .31 * N.x + .23 * N.y;
    float sheen = light(ray, vec3(-.76, .18, .61), 8.);
    c = c * (fold + weave - .10 * seam) + .12 * sheen;
    c += .064 * (1. - smoothstep(.0, .013 + aa, hem));
    c *= .65 + .35 * smoothstep(.0, .24, local.x);
  }
  // The rim and the reverse face share one glint as they turn edge-on.
  if (finish == MAT_DIAL || finish == MAT_STEEL) {
    float side = smoothstep(1.19, 1.55, abs(angle.y));
    float x = (world.x - origin.x) / .06;
    vec3 bevel = vec3(.60, .62, .66) + .33 * exp(-7. * (x + .35) * (x + .35)) - .26 * min(1., x * x);
    c = mix(c, bevel, side);
  }
  c *= .70 + .30 * smoothstep(.0, .14, world.y);
  if (finish == MAT_CHROME) {
    float front = construction * 1.54 - .24 - (local.x + .5 + .19 * local.y);
    float wire = smoothstep(-.09, .02, front);
    float lens = 1. - smoothstep(.12, .235, length(delta));
    vec3 mesh = vec3(.89, .91, .94) - .49 * max(grid(local.x * 16.), grid(local.y * 16.));
    c = mix(c, mesh * (.8 + .2 * N.y), max(wire, cursor.z * lens));
    c = mix(c, ink, smoothstep(.10, .16, front));
  } else if (finish == MAT_FELT || finish == MAT_THREAD) {
    c = mix(c, ink, max(construction, smoothstep(982., 1060., time + local.x * 112.)));
  } else if (finish == MAT_LACQUER || finish == MAT_RIBBED) {
    // Follow each letter's own landing. The dots settle before the flag folds.
    float sweep = finish == MAT_LACQUER ? .46 : -.46;
    c = mix(c, ink, smoothstep(.24, .85, construction + local.y * sweep));
  } else {
    c = mix(c, ink, construction);
  }
  float alpha = coverage;
  // Bring the rim to ink first. Then the original SVG supplies that rim
  // while the last reflections dissolve inside it.
  if (construction > .33 && finish != MAT_LANDSCAPE) {
    float inside = smoothstep(1.5 * px, 3. * px, inset());
    if (coverage < 1.) alpha *= inside;
    else c = mix(c, ink, (1. - inside) * smoothstep(.33, .58, construction));
  }
  color = vec4(clamp(c, 0., 1.) * alpha, alpha);
}
