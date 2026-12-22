/**
 * 本地二维码生成（基于打包进产物的 qrcode 依赖，无外部 API / 无 CDN / 无外网）。
 * 只暴露字符串 SVG 输出，供 Room 页直接渲染。
 */
import QRCode from "qrcode";

/** 生成本地 SVG 二维码（data URL 或内联 SVG 均可；返回内联 <svg> 字符串） */
export async function generateQrSvg(text: string, size = 180): Promise<string> {
  return QRCode.toString(text, {
    type: "svg",
    width: size,
    margin: 4,
    color: { dark: "#000000", light: "#ffffff" },
    errorCorrectionLevel: "M",
  });
}
