const { randomBytes, scryptSync } = require('node:crypto');
const fs = require('node:fs');

const password = fs.readFileSync(0, 'utf8').replace(/\r?\n$/, '');
if (password.length < 12 || password.length > 128) {
  console.error('Le mot de passe doit contenir entre 12 et 128 caractères.');
  process.exitCode = 1;
} else {
  const salt = randomBytes(16);
  console.log(`${salt.toString('hex')}:${scryptSync(password, salt, 64).toString('hex')}`);
}
