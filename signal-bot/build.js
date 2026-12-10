// Bot fayllarini yig'adi: saytdagi strategiya yadrosi (../core.js) + bot mantig'i (bot-core.js) + platforma.
// Ishga tushirish: node signal-bot/build.js
const fs = require("fs"), path = require("path");
const rd = (f) => fs.readFileSync(path.join(__dirname, f), "utf8");
const core = fs.readFileSync(path.join(__dirname, "..", "core.js"), "utf8");
const head = (src) => "// AVTOMATIK YIG'ILGAN FAYL — to'g'ridan-to'g'ri o'zgartirmang. Manba: core.js + signal-bot/bot-core.js + signal-bot/" + src + "\n" +
  "// MisterTred signal bot · https://github.com/abubakirshokirjonov0770/MisterTrade\n\n" +
  "var MTCore = (function () { var module = { exports: {} };\n" + core + "\nreturn module.exports; })();\n\n" + rd("bot-core.js") + "\n";
const outs = [["apps-script.js", "google-apps-script.gs"], ["cloudflare.js", "cloudflare-worker.js"]];
for (const [src, dst] of outs) {
  const text = head(src) + rd(src);
  fs.writeFileSync(path.join(__dirname, dst), text);
  console.log(dst + ": " + text.length + " bayt");
}
