/**
 * ต่อบรรทัดประวัติท้าย note ของใบขาย/ใบสั่งซื้อ: "[2026-12-09 13:42 UTC] ชื่อ client: ทำอะไรไป"
 * note เดิม (ที่ผู้ใช้กรอกไว้และบรรทัดก่อนหน้า) ไม่ถูกแก้ไข เพียงต่อท้าย
 */
export function appendNote(
  existing: string | null | undefined,
  clientName: string,
  text: string,
  now: Date = new Date(),
) {
  const stamp = now.toISOString().slice(0, 16).replace("T", " ");
  const line = `[${stamp} UTC] ${clientName}: ${text}`;

  return existing ? `${existing}\n${line}` : line;
}
