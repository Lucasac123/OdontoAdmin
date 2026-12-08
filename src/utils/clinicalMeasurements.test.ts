import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCalibratedDistanceMm,
  computePerioBoneLoss,
  computeWinterImpactionAngle,
  evaluateRoodShehabRisk,
  ROOD_SHEHAB_SIGNS,
} from './clinicalMeasurements';

test('computePerioBoneLoss classifies AAP/EFP 2018 stages and is scale-invariant', () => {
  const s1 = computePerioBoneLoss({ x: 100, y: 200 }, { x: 100, y: 212 }, { x: 100, y: 300 });
  assert.equal(s1.percentage, 12);
  assert.equal(s1.stage, 'Estágio I');

  const s2 = computePerioBoneLoss({ x: 100, y: 200 }, { x: 100, y: 225 }, { x: 100, y: 300 });
  assert.equal(s2.percentage, 25);
  assert.equal(s2.stage, 'Estágio II');

  const s3 = computePerioBoneLoss({ x: 100, y: 200 }, { x: 100, y: 245 }, { x: 100, y: 300 });
  assert.equal(s3.percentage, 45);
  assert.equal(s3.stage, 'Estágio III/IV');

  // 2x magnification must yield identical percentage
  const s3Scaled = computePerioBoneLoss({ x: 200, y: 400 }, { x: 200, y: 490 }, { x: 200, y: 600 });
  assert.equal(s3Scaled.percentage, s3.percentage);
  assert.match(s3.reference, /Tonetti/);
});

test('computeWinterImpactionAngle classifies Vertical, Mesioangular, Horizontal, and Distoangular symmetrically', () => {
  // Right lower quadrant (screen left: 47 is at x=200, 48 is distal at x=130)
  const m2CrownR = { x: 200, y: 500 };
  const m2ApexR = { x: 200, y: 600 };

  const vert = computeWinterImpactionAngle(m2CrownR, m2ApexR, { x: 130, y: 500 }, { x: 130, y: 600 });
  assert.equal(vert.classification, 'Vertical');
  assert.equal(vert.angleDeg, 0);

  // 48 crown tilted toward 47 (+x) at ~45 deg => Mesioangular
  const mesioR = computeWinterImpactionAngle(m2CrownR, m2ApexR, { x: 170, y: 530 }, { x: 100, y: 600 });
  assert.equal(mesioR.classification, 'Mesioangular');
  assert.ok(mesioR.angleDeg > 10 && mesioR.angleDeg < 80);

  // 48 horizontal pointing at 47 => Horizontal (~90 deg)
  const horizR = computeWinterImpactionAngle(m2CrownR, m2ApexR, { x: 180, y: 550 }, { x: 80, y: 550 });
  assert.equal(horizR.classification, 'Horizontal');
  assert.ok(horizR.angleDeg >= 80 && horizR.angleDeg <= 100);

  // 48 crown tilted away from 47 (-x) => Distoangular (< -10 deg)
  const distoR = computeWinterImpactionAngle(m2CrownR, m2ApexR, { x: 90, y: 530 }, { x: 140, y: 600 });
  assert.equal(distoR.classification, 'Distoangular');
  assert.ok(distoR.angleDeg < -10);

  // Left lower quadrant mirror (37 is at x=800, 38 is distal at x=870, mesial is -x)
  const m2CrownL = { x: 800, y: 500 };
  const m2ApexL = { x: 800, y: 600 };
  const mesioL = computeWinterImpactionAngle(m2CrownL, m2ApexL, { x: 830, y: 530 }, { x: 900, y: 600 });
  assert.equal(mesioL.classification, 'Mesioangular');
});

test('ROOD_SHEHAB_SIGNS lists 7 signs and evaluateRoodShehabRisk recommends TCFC accurately', () => {
  assert.equal(ROOD_SHEHAB_SIGNS.length, 7);

  const none = evaluateRoodShehabRisk([]);
  assert.equal(none.riskLevel, 'low');
  assert.equal(none.recommendTcfc, false);
  assert.match(none.reference, /95,9–97,7%|95\.9–97\.7%/);

  const one = evaluateRoodShehabRisk(['white_line_interruption', 'white_line_interruption', 'invalid_id']);
  assert.equal(one.count, 1);
  assert.equal(one.riskLevel, 'moderate');
  assert.equal(one.recommendTcfc, true);

  const two = evaluateRoodShehabRisk(['root_darkening', 'canal_diversion']);
  assert.equal(two.count, 2);
  assert.equal(two.riskLevel, 'high');
  assert.equal(two.recommendTcfc, true);
});

test('computeCalibratedDistanceMm uses known calibration or MF 1.27x with 1.5mm safety disclaimer', () => {
  const uncal = computeCalibratedDistanceMm({ x: 500, y: 500 }, { x: 500, y: 600 }, 1000, 500);
  assert.ok(uncal.mm > 0);
  assert.equal(uncal.isCalibrated, false);
  assert.equal(uncal.verticalMf, 1.27);
  assert.match(uncal.disclaimer, /1,5 mm/);
  assert.match(uncal.disclaimer, /Vazquez/);

  // 100px vertical span at 5 px/mm calibration = 20 mm
  const cal = computeCalibratedDistanceMm({ x: 500, y: 500 }, { x: 500, y: 700 }, 1000, 500, 5);
  assert.equal(cal.mm, 20);
  assert.equal(cal.isCalibrated, true);
});
