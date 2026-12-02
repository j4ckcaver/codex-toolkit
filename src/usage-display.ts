// The App Server reports consumed quota, not remaining allowance.
export function remainingPercent(usedPercent:number):number {
  if(!Number.isFinite(usedPercent))throw new Error("Invalid usage percentage.");
  return Math.round((100-Math.min(100,Math.max(0,usedPercent)))*100)/100;
}
