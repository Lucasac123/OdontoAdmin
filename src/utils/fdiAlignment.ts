/**
 * Monotonic Dynamic Programming FDI tooth sequence alignment using panoramic
 * arch morphometry priors (relative arch position + relative tooth width + AI hints).
 */

export const EXPECTED_REL_X = [0.055, 0.145, 0.245, 0.355, 0.465, 0.610, 0.770, 0.920] as const;

export const EXPECTED_REL_WIDTH_UPPER = [0.95, 0.80, 0.92, 0.88, 0.88, 1.38, 1.30, 1.15] as const;
export const EXPECTED_REL_WIDTH_LOWER = [0.72, 0.76, 0.88, 0.88, 0.90, 1.42, 1.34, 1.20] as const;

export interface QuadrantToothCandidate {
  box2d: [number, number, number, number];
  aiToothNumber?: number;
  aiConfidence?: number;
  label?: string;
}

export interface QuadrantAlignmentResult {
  assignments: { candidateIndex: number; toothNumber: number; slot: number }[];
  inferredMissing: number[];
}

interface OrderedCandidate {
  candidateIndex: number;
  box2d: [number, number, number, number];
  dist: number;
  w: number;
  aiToothNumber?: number;
  aiConfidence?: number;
}

export function alignQuadrantFdiDP(
  candidates: QuadrantToothCandidate[],
  quadrant: 1 | 2 | 3 | 4,
  qMidX: number,
  archHalfSpan: number,
  medianW: number
): QuadrantAlignmentResult {
  if (!candidates || candidates.length === 0) {
    return { assignments: [], inferredMissing: [] };
  }

  const isUpper = quadrant === 1 || quadrant === 2;
  const isSameArchFdi = (fdi?: number): boolean => {
    if (fdi === undefined || fdi < 11 || fdi > 48) return false;
    const fq = Math.floor(fdi / 10);
    return isUpper ? fq === 1 || fq === 2 : fq === 3 || fq === 4;
  };

  let ordered: OrderedCandidate[] = candidates
    .map((c, idx) => {
      const cx = (c.box2d[1] + c.box2d[3]) / 2;
      const w = Math.max(8, c.box2d[3] - c.box2d[1]);
      return {
        candidateIndex: idx,
        box2d: c.box2d,
        dist: Math.abs(cx - qMidX),
        w,
        aiToothNumber: c.aiToothNumber,
        aiConfidence: c.aiConfidence,
      };
    })
    .sort((a, b) => a.dist - b.dist);

  // If >8 boxes exist in one permanent quadrant, keep the 8 strongest candidates for DP alignment
  if (ordered.length > 8) {
    const scored = ordered
      .map((item) => {
        const hasValidHint = isSameArchFdi(item.aiToothNumber);
        const h = Math.max(8, item.box2d[2] - item.box2d[0]);
        const confBonus = item.aiConfidence !== undefined ? item.aiConfidence * 500 : 0;
        return {
          item,
          score: (hasValidHint ? 1000 : 0) + confBonus + item.w * h,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 8)
      .map((entry) => entry.item)
      .sort((a, b) => a.dist - b.dist);
    ordered = scored;
  }

  const m = ordered.length;

  const isLeftSide = quadrant === 1 || quadrant === 4;
  const widthPrior = isUpper ? EXPECTED_REL_WIDTH_UPPER : EXPECTED_REL_WIDTH_LOWER;
  const safeMedianW = Math.max(12, medianW);
  const maxDist = ordered[m - 1].dist;
  const span = Math.max(archHalfSpan, safeMedianW * 7.2, maxDist + safeMedianW * 0.5);

  const edgeGap0 = isLeftSide
    ? Math.max(0, qMidX - ordered[0].box2d[3])
    : Math.max(0, ordered[0].box2d[1] - qMidX);

  const edgeGaps: number[] = new Array(m).fill(0);
  edgeGaps[0] = edgeGap0;
  for (let i = 1; i < m; i++) {
    const prev = ordered[i - 1];
    const cur = ordered[i];
    const rawGap = isLeftSide ? prev.box2d[1] - cur.box2d[3] : cur.box2d[1] - prev.box2d[3];
    edgeGaps[i] = Math.max(0, rawGap);
  }

  const emitCost = (i: number, slot1Based: number): number => {
    const item = ordered[i];
    const relDist = Math.min(1, item.dist / span);
    const posCost = 1.35 * Math.abs(relDist - EXPECTED_REL_X[slot1Based - 1]);
    const relWidth = Math.min(2.2, item.w / safeMedianW);
    const widthCost = 0.45 * Math.abs(relWidth - widthPrior[slot1Based - 1]);

    let aiCost = 0;
    const aiNum = item.aiToothNumber;
    if (isSameArchFdi(aiNum) && aiNum !== undefined) {
      const aiSlot = aiNum % 10;
      const exactQuad = Math.floor(aiNum / 10) === quadrant;
      const mirrorFactor = exactQuad ? 1.0 : 0.9;
      const confScale =
        item.aiConfidence !== undefined
          ? Math.max(0.45, Math.min(1.25, item.aiConfidence / 0.72))
          : 1.0;
      const weight = mirrorFactor * confScale;
      const isLandmarkSlot = aiSlot === 1 || aiSlot === 3 || aiSlot === 6 || aiSlot === 8;

      if (aiSlot === slot1Based) {
        aiCost = (isLandmarkSlot ? -0.82 : -0.7) * weight;
      } else if (Math.abs(aiSlot - slot1Based) === 1) {
        aiCost = 0.16 * weight;
      } else {
        // Penalize crossing molar/premolar anatomical boundary more strongly
        const crossesMolarBoundary =
          (aiSlot >= 6 && slot1Based <= 5) || (aiSlot <= 5 && slot1Based >= 6);
        aiCost = (crossesMolarBoundary ? 0.65 : 0.48) * weight;
      }
    }

    // Penalize assigning slot 8 (wisdom tooth) when <=7 teeth exist in quadrant and no distal gap precedes the last tooth
    let slot8Penalty = 0;
    const aiHasSlot8 =
      isSameArchFdi(aiNum) && aiNum !== undefined && aiNum % 10 === 8 && (item.aiConfidence ?? 0.7) >= 0.6;
    if (
      slot1Based === 8 &&
      m <= 7 &&
      i === m - 1 &&
      edgeGaps[m - 1] <= safeMedianW * 0.65 &&
      !aiHasSlot8
    ) {
      slot8Penalty = 0.55;
    }

    return posCost + widthCost + aiCost + slot8Penalty;
  };

  // DP tables: dp[i][s] for i in 0..m-1, s in 1..8
  const INF = 1e9;
  const dp: number[][] = Array.from({ length: m }, () => new Array(9).fill(INF));
  const parent: number[][] = Array.from({ length: m }, () => new Array(9).fill(-1));

  // Base case i = 0
  const maxStartSlot = 8 - (m - 1);
  const expectedSkipped0 =
    edgeGap0 > safeMedianW * 0.95 ? Math.min(3, Math.round(edgeGap0 / (safeMedianW * 0.95))) : 0;

  for (let s = 1; s <= maxStartSlot; s++) {
    const skippedBefore = s - 1;
    const tightStartPenalty =
      edgeGap0 <= safeMedianW * 0.65 && skippedBefore > 0 ? 0.55 * skippedBefore : 0;
    const startGapCost = 0.9 * Math.abs(skippedBefore - expectedSkipped0) + tightStartPenalty;
    dp[0][s] = emitCost(0, s) + startGapCost;
  }

  // Transitions i = 1..m-1
  for (let i = 1; i < m; i++) {
    const minS = i + 1;
    const maxS = 8 - (m - 1 - i);
    const gap = edgeGaps[i];
    const expectedSkipped =
      gap > safeMedianW * 0.62 ? Math.min(3, Math.round(gap / (safeMedianW * 1.05))) : 0;

    for (let s = minS; s <= maxS; s++) {
      const em = emitCost(i, s);
      for (let prevS = i; prevS < s; prevS++) {
        if (dp[i - 1][prevS] >= INF) continue;
        const skipped = s - prevS - 1;
        const tightGapPenalty = gap <= safeMedianW * 0.40 && skipped > 0 ? 0.70 * skipped : 0;
        const overSkipPenalty =
          skipped >= 2 && gap < safeMedianW * 1.85 ? 0.55 * (skipped - 1) : 0;
        const transCost =
          1.05 * Math.abs(skipped - expectedSkipped) + tightGapPenalty + overSkipPenalty;
        const cand = dp[i - 1][prevS] + transCost + em;
        if (cand < dp[i][s]) {
          dp[i][s] = cand;
          parent[i][s] = prevS;
        }
      }
    }
  }

  // Backtrack from best ending slot in [m..8] (tie-break toward smaller s)
  let bestEndS = m;
  let bestTotal = INF;
  for (let s = m; s <= 8; s++) {
    if (dp[m - 1][s] < bestTotal - 1e-6) {
      bestTotal = dp[m - 1][s];
      bestEndS = s;
    }
  }

  const chosenSlots = new Array<number>(m);
  let curS = bestEndS;
  for (let i = m - 1; i >= 0; i--) {
    chosenSlots[i] = curS;
    curS = parent[i][curS];
  }

  const assignments = ordered.map((item, idx) => ({
    candidateIndex: item.candidateIndex,
    toothNumber: quadrant * 10 + chosenSlots[idx],
    slot: chosenSlots[idx],
  }));

  const inferredMissing: number[] = [];
  if (chosenSlots[0] >= 2 && edgeGap0 > safeMedianW * 1.1) {
    for (let s = 1; s < chosenSlots[0] && s <= 7; s++) {
      inferredMissing.push(quadrant * 10 + s);
    }
  }
  for (let i = 1; i < chosenSlots.length; i++) {
    for (let s = chosenSlots[i - 1] + 1; s < chosenSlots[i]; s++) {
      if (s <= 7) {
        inferredMissing.push(quadrant * 10 + s);
      }
    }
  }

  return { assignments, inferredMissing };
}

function scoreArchMidline(
  boxes: [number, number, number, number][],
  archMidX: number,
  fallbackMidX: number,
  hasCentralAnchor: boolean
): number {
  let score = -Math.abs(archMidX - fallbackMidX) / 40;
  if (hasCentralAnchor) score += 4;
  if (boxes.length === 16 && Math.abs(archMidX - fallbackMidX) <= 55) score += 3;

  let leftCnt = 0;
  let rightCnt = 0;
  for (const b of boxes) {
    const cx = (b[1] + b[3]) / 2;
    if (cx <= archMidX) leftCnt++;
    else rightCnt++;
  }
  if (boxes.length >= 12 && Math.abs(leftCnt - rightCnt) <= 1) {
    score += 2;
  }
  return score;
}

/**
 * Couples upper and lower arch midlines so missing molars or asymmetric gaps on one arch
 * cannot drag its midline away from the contralateral/antagonist central incisors.
 */
export function coupleInterArchMidlines(params: {
  upperBoxes: [number, number, number, number][];
  lowerBoxes: [number, number, number, number][];
  upperMidX: number;
  lowerMidX: number;
  fallbackMidX: number;
  upperHasCentralAnchor: boolean;
  lowerHasCentralAnchor: boolean;
  maxDelta?: number;
}): { upperMidX: number; lowerMidX: number } {
  const {
    upperBoxes,
    lowerBoxes,
    upperMidX,
    lowerMidX,
    fallbackMidX,
    upperHasCentralAnchor,
    lowerHasCentralAnchor,
    maxDelta = 22,
  } = params;

  if (Math.abs(upperMidX - lowerMidX) <= maxDelta) {
    return { upperMidX, lowerMidX };
  }

  const upperScore = scoreArchMidline(upperBoxes, upperMidX, fallbackMidX, upperHasCentralAnchor);
  const lowerScore = scoreArchMidline(lowerBoxes, lowerMidX, fallbackMidX, lowerHasCentralAnchor);

  if (upperScore >= lowerScore) {
    const clampedLower = Math.max(upperMidX - maxDelta, Math.min(upperMidX + maxDelta, lowerMidX));
    return {
      upperMidX,
      lowerMidX: Math.round(upperMidX * 0.75 + clampedLower * 0.25),
    };
  }

  const clampedUpper = Math.max(lowerMidX - maxDelta, Math.min(lowerMidX + maxDelta, upperMidX));
  return {
    upperMidX: Math.round(lowerMidX * 0.75 + clampedUpper * 0.25),
    lowerMidX,
  };
}
