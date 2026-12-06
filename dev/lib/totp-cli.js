// Prints the current 6-digit code for a TOTP secret (local testing of the mock MFA only).
// Usage: npm run totp -- <SECRET>
import { totp } from './totp.js';
const secret = process.argv[2];
if (!secret) { console.error('Usage: npm run totp -- <SECRET>'); process.exit(1); }
console.log(totp(secret));
