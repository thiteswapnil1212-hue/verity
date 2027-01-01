import QRCode from "qrcode";
// QR for the share link only. The card id is validated to a safe shape
// and the encoded URL is always this site's own employer view, so the
// route cannot be used to mint QR codes for arbitrary links.
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const card = url.searchParams.get("card") ?? "";
  if (!card || card.length > 6000 || /[\s<>"]/.test(card)) return new Response("Bad card", { status: 400 });
  const target = `${url.origin}/app?tab=employer&card=${encodeURIComponent(card)}`;
  const svg = await QRCode.toString(target, { type: "svg", margin: 1, width: 180, errorCorrectionLevel: "M" });
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "private, max-age=3600" } });
}
