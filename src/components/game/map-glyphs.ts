/** Small marks drawn on the radar and the world map canvases. */

/** An airfield: a plane seen from above, nose to the north, on a paper disc of radius `r`. */
export function drawPlaneMark(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, paper = "#fff7e6", ink = "#1f1a2e") {
  const s = r * 0.7;
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = paper;
  ctx.fill();
  ctx.lineWidth = Math.max(1, r * 0.16);
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.beginPath();
  ctx.moveTo(0, -s);
  ctx.lineTo(s * 0.18, -s * 0.3);
  ctx.lineTo(s, s * 0.2);
  ctx.lineTo(s, s * 0.44);
  ctx.lineTo(s * 0.18, s * 0.2);
  ctx.lineTo(s * 0.13, s * 0.62);
  ctx.lineTo(s * 0.42, s * 0.84);
  ctx.lineTo(s * 0.42, s);
  ctx.lineTo(0, s * 0.86);
  ctx.lineTo(-s * 0.42, s);
  ctx.lineTo(-s * 0.42, s * 0.84);
  ctx.lineTo(-s * 0.13, s * 0.62);
  ctx.lineTo(-s * 0.18, s * 0.2);
  ctx.lineTo(-s, s * 0.44);
  ctx.lineTo(-s, s * 0.2);
  ctx.lineTo(-s * 0.18, -s * 0.3);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
