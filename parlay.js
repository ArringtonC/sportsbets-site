/* Odds math. Runs in the browser and in node (`node parlay.js` runs the self-check). */

// American odds -> implied probability (still contains the book's vig).
function impliedProb(american) {
  return american < 0 ? -american / (-american + 100) : 100 / (american + 100);
}

// American odds -> decimal payout multiplier (stake included).
function toDecimal(american) {
  return american < 0 ? 1 + 100 / -american : 1 + american / 100;
}

function toAmerican(decimal) {
  return decimal >= 2 ? Math.round((decimal - 1) * 100) : Math.round(-100 / (decimal - 1));
}

// Both sides of a game add up to >100%. That excess is the book's cut.
// Split it proportionally to get the market's honest estimate of each side.
function devig(oddsA, oddsB) {
  const a = impliedProb(oddsA), b = impliedProb(oddsB);
  const total = a + b;
  return { a: a / total, b: b / total, vig: total - 1 };
}

// Every moneyline side in a week, ranked safest first.
function buildLegs(games) {
  const legs = [];
  for (const g of games) {
    if (g.mlHome == null || g.mlAway == null) continue;
    const fair = devig(g.mlHome, g.mlAway);
    legs.push({ game: g, side: 'home', team: g.home, opp: g.away, odds: g.mlHome, prob: fair.a, vig: fair.vig });
    legs.push({ game: g, side: 'away', team: g.away, opp: g.home, odds: g.mlAway, prob: fair.b, vig: fair.vig });
  }
  return legs.sort((x, y) => y.prob - x.prob);
}

// The k safest legs ARE the highest-probability k-leg parlay: probabilities
// multiply, so greedy is already optimal. No combinatorics needed.
// ponytail: one leg per game — same-game legs correlate and break the multiply.
function bestParlay(legs, k) {
  const picked = [];
  const usedGames = new Set();
  for (const leg of legs) {
    if (picked.length === k) break;
    if (usedGames.has(leg.game.id)) continue;
    usedGames.add(leg.game.id);
    picked.push(leg);
  }
  if (picked.length < k) return null;

  const decimal = picked.reduce((d, l) => d * toDecimal(l.odds), 1);
  const prob = picked.reduce((p, l) => p * l.prob, 1);
  return {
    legs: picked,
    decimal,
    american: toAmerican(decimal),
    prob,
    payout: (stake) => stake * decimal,
    // Positive = the parlay pays more than its true risk deserves.
    edge: prob * decimal - 1,
  };
}

function fmtAmerican(o) {
  return o > 0 ? `+${o}` : `${o}`;
}

function demo() {
  const near = (a, b, tol = 1e-6) => Math.abs(a - b) < tol;
  const ok = (cond, msg) => { if (!cond) throw new Error(msg); };

  ok(near(impliedProb(-200), 2 / 3), 'impliedProb(-200) should be 0.667');
  ok(near(impliedProb(+100), 0.5), 'impliedProb(+100) should be 0.5');
  ok(near(toDecimal(-200), 1.5), 'toDecimal(-200) should be 1.5');
  ok(near(toDecimal(+150), 2.5), 'toDecimal(+150) should be 2.5');
  ok(toAmerican(2.5) === 150, 'toAmerican(2.5) should be +150');
  ok(toAmerican(1.5) === -200, 'toAmerican(1.5) should be -200');

  // A perfectly fair pick'em has no vig and both sides land on 50%.
  const fair = devig(+100, +100);
  ok(near(fair.a, 0.5) && near(fair.vig, 0), 'pick-em should de-vig to 50/50');

  // -180 / +150 is a real book price: the two sides sum over 100%.
  const real = devig(-180, +150);
  ok(real.vig > 0.02 && real.vig < 0.06, `vig out of range: ${real.vig}`);
  ok(near(real.a + real.b, 1), 'de-vigged sides must sum to 1');
  ok(real.a < impliedProb(-180), 'de-vig must shrink the favorite');

  const games = [
    { id: '1', home: { abbr: 'KC' }, away: { abbr: 'DEN' }, mlHome: -300, mlAway: +240 },
    { id: '2', home: { abbr: 'SEA' }, away: { abbr: 'NE' }, mlHome: -180, mlAway: +150 },
    { id: '3', home: { abbr: 'NYG' }, away: { abbr: 'DAL' }, mlHome: +120, mlAway: -140 },
    { id: '4', home: { abbr: 'CHI' }, away: { abbr: 'CAR' }, mlHome: null, mlAway: null },
  ];
  const legs = buildLegs(games);
  ok(legs.length === 6, `unpriced games must be skipped, got ${legs.length}`);
  ok(legs[0].team.abbr === 'KC', 'biggest favorite must rank first');
  ok(legs.every((l, i) => i === 0 || legs[i - 1].prob >= l.prob), 'legs must be sorted');

  const p3 = bestParlay(legs, 3);
  ok(p3.legs.length === 3, '3-leg parlay needs 3 legs');
  ok(new Set(p3.legs.map((l) => l.game.id)).size === 3, 'no two legs from one game');
  // .718 * .616 * .562 -- three favorites is a coin flip you lose 3 times out of 4.
  ok(p3.prob > 0.2 && p3.prob < 0.35, `3 favorites should hit ~25%, got ${p3.prob}`);
  ok(near(p3.decimal, p3.legs.reduce((d, l) => d * toDecimal(l.odds), 1)), 'decimal is the product');
  ok(p3.edge < 0, 'a straight favorite parlay must be -EV after vig');

  ok(bestParlay(legs, 99) === null, 'asking for more legs than games returns null');

  console.log('parlay.js: all checks passed');
  console.log(`  3-leg: ${p3.legs.map((l) => l.team.abbr).join(' + ')} = ${fmtAmerican(p3.american)}`
    + ` | hits ${(p3.prob * 100).toFixed(1)}% | $10 -> $${p3.payout(10).toFixed(2)}`);
}

if (typeof module !== 'undefined' && require.main === module) demo();
