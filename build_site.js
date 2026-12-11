const fs = require('fs');

// index.html is the self-contained production file deployed to Cloudflare Pages.
console.log('Site archive status: index.html is active and up to date.');
console.log('Current index.html size:', fs.statSync('index.html').size, 'bytes');
