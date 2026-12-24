// 用 macOS 自带的 ICU 生成 tools/han.tsv：汉字、常用读音、简体。
//   swift tools/import/han.swift > tools/han.tsv
import Foundation
func icu(_ s: String, _ id: String) -> String {
  let m = NSMutableString(string: s)
  CFStringTransform(m, nil, id as CFString, false)
  return m as String
}
for v in 0x3400...0x9FFF {
  let c = String(UnicodeScalar(v)!)
  let py = icu(c, "Han-Latin"), s = icu(c, "Hant-Hans")
  if py != c || s != c { print(c, py == c ? "" : py, s, separator: "\t") }
}
