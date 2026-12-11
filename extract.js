const fs = require('fs');
const html = fs.readFileSync('index.html', 'utf8');

const tbodyMatch = html.match(/<tbody>([\s\S]*?)<\/tbody>/i);
if (!tbodyMatch) {
  console.log('No tbody found');
  process.exit(1);
}
const tbody = tbodyMatch[1];
const rowRegex = /<tr>([\s\S]*?)<\/tr>/gi;
let match;
const items = [];

while ((match = rowRegex.exec(tbody)) !== null) {
  const rowContent = match[1];
  const tdMatches = [...rowContent.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)];
  if (tdMatches.length >= 2) {
    const td1 = tdMatches[0][1];
    const td2 = tdMatches[1][1];

    const iconMatch = td1.match(/<img[^>]+src=["']([^"']+)["'][^>]*>/i);
    const icon = iconMatch ? iconMatch[1] : '';
    const title = td1.replace(/<img[^>]*>/i, '').replace(/<[^>]+>/g, '').trim();

    const linkMatch = td2.match(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    const downloadUrl = linkMatch ? linkMatch[1] : '';

    let info = '';
    const showIdx = td2.indexOf('showInfo(');
    if (showIdx !== -1) {
      // Find the opening quote of the argument
      const quoteChar = td2[showIdx + 9]; // ' or "
      const startQuote = showIdx + 10;
      // The closing quote before )">Info</span> or )'>Info</span>
      const infoSpanEnd = td2.lastIndexOf('>Info</span>');
      const closeParen = td2.lastIndexOf(')', infoSpanEnd);
      const endQuote = td2.lastIndexOf(quoteChar, closeParen);
      if (endQuote > startQuote) {
        info = td2.substring(startQuote, endQuote)
          .replace(/\\n/g, '\n')
          .replace(/\\'/g, "'")
          .replace(/\\"/g, '"');
      }
    }

    items.push({ title, icon, downloadUrl, info });
  }
}

console.log('Extracted', items.length, 'items');
fs.writeFileSync('items.json', JSON.stringify(items, null, 2), 'utf8');
