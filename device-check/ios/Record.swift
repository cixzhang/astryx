import Foundation

func writeResult(_ kind: String, _ name: String, _ ok: Bool, _ detail: String) {
  let line = "RESULT | ios | \(kind) | \(ok ? "PASS" : "FAIL") | \(name) | \(detail)\n"
  print(line)
  guard let dir = ProcessInfo.processInfo.environment["CHECK_DIR"] else { return }
  let path = "\(dir)/results.txt"
  if !FileManager.default.fileExists(atPath: path) { FileManager.default.createFile(atPath: path, contents: nil) }
  guard let file = FileHandle(forWritingAtPath: path) else { return }
  file.seekToEndOfFile()
  file.write(line.data(using: .utf8)!)
  file.closeFile()
}
