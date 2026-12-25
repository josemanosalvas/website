// Positions are local to the o. One spring per strand, shared by all three
// vertices. The root stays on the cloth and the free tip follows the brush.
struct Frame {
  hand: vec4f,
  settings: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var<storage, read> yarn: array<u32>;
@group(0) @binding(2) var<storage, read_write> spring: array<vec4f>;
@group(0) @binding(3) var<storage, read> motion: array<vec4f>;

@compute @workgroup_size(64)
fn comb(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= arrayLength(&spring)) { return; }
  let root = unpack2x16snorm(yarn[i * 9u]);
  let away = root - frame.hand.xy;
  let press = frame.hand.z * exp(-95. * dot(away, away));
  let goal = press * (.78 * away - .013 * normalize(root));

  // Analytic solution for a damped oscillator. Use elapsed seconds, including
  // a late frame, and snap exactly to equilibrium on the final dispatch.
  let dt = frame.hand.w;
  let a = spring[i].xy - goal;
  let b = (spring[i].zw + 18. * a) / 26.;
  let wave = vec2f(cos(26. * dt), sin(26. * dt)) * exp(-18. * dt);
  let gap = a * wave.x + b * wave.y;
  let velocity = 26. * (b * wave.x - a * wave.y) - 18. * gap;
  spring[i] = select(vec4f(goal + gap, velocity), vec4f(goal, 0., 0.), dt == 0.);
}

struct Out {
  @builtin(position) pos: vec4f,
  @location(0) color: vec3f,
}

fn illuminate(p: vec3f, n: vec3f, fiber: vec3f, shade: f32) -> Out {
  // Match the WebGL nap at rest. Only a moving light adds a fibre glint.
  let diffuse = clamp(.71 + .27*n.y - .14*n.x, 0., 1.);
  let depth = smoothstep(.11, .34, length(p.xy));
  let amber = mix(vec3f(.67,.265,.003), vec3f(1.36,1.01,.043), diffuse * (.34 + .66*depth));
  let light = normalize(vec3f(frame.hand.xy, .45));
  let alignment = dot(light, fiber);
  let glint = .25 * frame.hand.z * pow(max(0., 1. - alignment*alignment), 7.);
  var color = (amber + .16*pow(max(n.y, 0.), 3.) + vec3f(1.,.92,.56)*glint) * shade;
  color *= .7 + .3*smoothstep(0., .14, .61 + 1.52*p.y);
  if (frame.settings.x > 0.) { color = .5 + .5 * n; }
  return Out(vec4f(p.x * .95, p.y * 2., .5 - p.z, 1.), color);
}

@vertex
fn shell(@location(0) pos: vec3f, @location(1) n: vec3f) -> Out {
  return illuminate(pos, n, n, 1.);
}

@vertex
fn thread(@builtin(vertex_index) id: u32) -> Out {
  let i = id / 3u;
  let j = id * 3u;
  let k = 9u * i;
  let xy = unpack2x16snorm(yarn[j]);
  let zn = unpack2x16snorm(yarn[j+1u]);
  let tint = unpack2x16snorm(yarn[j+2u]);
  let root = vec3f(unpack2x16snorm(yarn[k]), unpack2x16snorm(yarn[k+1u]).x);
  let tip = vec3f(unpack2x16snorm(yarn[k+6u]), unpack2x16snorm(yarn[k+7u]).x);
  let bend = vec3f(motion[i].xy, -length(motion[i].xy) * .43);
  let p = vec3f(xy, zn.x) + select(vec3f(0.), bend, id % 3u == 2u);
  let normal = vec2f(zn.y, tint.x);
  let n = normalize(vec3f(normal, sign(p.z)*sqrt(max(0.,1. - dot(normal, normal)))) + bend);
  return illuminate(p, n, normalize(tip + bend - root), 2. * tint.y);
}

@fragment
fn paint(in: Out) -> @location(0) vec4f { return vec4f(in.color, 1.); }
