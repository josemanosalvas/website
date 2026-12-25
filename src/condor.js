// A small enamel sculpture. Each quill is a curved, closed surface. Join
// the pieces once so a whole wing stroke costs one draw call.
export function condor(surface) {
  const quills = [];
  const black = [.036, .045, .078], slate = [.105, .138, .209], ivory = [.98, .958, .866];
  const copper = [.67, .101, .053], gold = [1, .62, .12];
  const { cos, sin, PI, hypot } = Math;

  // Sweep an oval from base to tip in the picture plane. The last three
  // components carry enamel colour. The shader finds normals after flexing.
  function quill(color, x, y, u, v, width, thick, z, arch = 0, taper = 0) {
    const dx = u - x, dy = v - y, length = hypot(dx, dy);
    quills.push((a, b) => {
      const t = .5 - .5 * cos(b * PI), r = sin(b * PI) * (1 + taper * (1 - 2 * t));
      const cross = width * cos(2 * PI * a) * r;
      return [x + t * dx - cross * dy / length, y + t * dy + cross * dx / length + 4 * arch * t * (1 - t),
        z + thick * sin(2 * PI * a) * r, ...color];
    });
  }

  for (const side of [-1, 1]) {
    // Broad secondaries give way to six separated flight feathers at the wrist.
    for (let i = 0; i < 6; i++) {
      quill(i % 2 ? black : [.066, .082, .13], side * (.113 + .01 * i), .065,
        side * [.296, .36, .393, .408, .397, .368][i], .006 + .032 * i,
        .021, .012, -.028 + .005 * i, -.012, .29);
    }
    for (let i = 0; i < 7; i++) {
      quill(black, side * (.037 + .021 * i), .042 + .004 * i,
        side * (.089 + .033 * i), -.069 + .011 * i, .023, .016, -.012 + .003 * i, -.005);
    }
    quill(slate, .008 * side, -.016, .28 * side, .092, .062, .033, .01, .017);
    quill(ivory, .063 * side, .008, .292 * side, .091, .023, .013, .038, -.009);
    quill(black, .007 * side, .037, .272 * side, .104, .036, .019, .037, .016);
    quill(slate, .046 * side, .061, .244 * side, .112, .014, .014, .049, .01);
  }
  for (let i = -2; i <= 2; i++) {
    quill(i % 2 ? slate : black, 0, -.024, .032 * i, -.15 + i * i * .005, .021, .013, .016);
  }
  quill(black, 0, -.114, 0, .068, .054, .057, .04, 0, -.23);
  quill(ivory, -.051, .046, .048, .046, .021, .048, .074, -.012);
  quill(copper, -.004, .046, -.035, .116, .024, .027, .082);
  quill(copper, -.066, .105, -.016, .103, .022, .03, .091);
  quill(gold, -.049, .10, -.088, .074, .013, .014, .097, .012, .16);
  quill(black, -.049, .108, -.036, .108, .006, .005, .12);
  return surface(10, 12, (a, b, i) => quills[i](a, b), quills.length);
}
