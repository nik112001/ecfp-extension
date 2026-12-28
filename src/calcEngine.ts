// eCFP Calculation Engine — spec §4.3
// Formula: gCO2e = (E_base + E_data × sizeMB × I_mix) × R_factor

const E_BASE = 0.3;       // g CO₂e baseline per email
const E_DATA = 11;        // g CO₂e per MB
const I_MIX_INTERNET = 1.0;
const I_MIX_INTRANET = 0.6;
const R_FACTOR_CAP = 3.0;
const G_PER_KM = 170;     // g CO₂e per km driven

export type Tier = "low" | "med" | "high";

export interface CalcInput {
  sizeMB: number;
  recipientCount: number;
  isIntranet: boolean;
}

export interface CalcResult {
  gCO2e: number;
  tier: Tier;
  tierLabel: "LOW" | "MED" | "HIGH";
  tierColor: string;
  kmDriven: number;
}

export function calcFootprint(input: CalcInput): CalcResult {
  const { sizeMB, recipientCount, isIntranet } = input;
  const iMix = isIntranet ? I_MIX_INTRANET : I_MIX_INTERNET;
  const rFactor = Math.min(1 + 0.25 * (recipientCount - 1), R_FACTOR_CAP);
  const gCO2e = (E_BASE + E_DATA * sizeMB * iMix) * rFactor;
  const kmDriven = gCO2e / G_PER_KM;

  let tier: Tier;
  let tierLabel: "LOW" | "MED" | "HIGH";
  let tierColor: string;
  if (gCO2e < 2) {
    tier = "low"; tierLabel = "LOW"; tierColor = "#2e7d4f";
  } else if (gCO2e <= 10) {
    tier = "med"; tierLabel = "MED"; tierColor = "#c19c00";
  } else {
    tier = "high"; tierLabel = "HIGH"; tierColor = "#d13438";
  }

  return { gCO2e, tier, tierLabel, tierColor, kmDriven };
}
