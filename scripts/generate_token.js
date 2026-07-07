const { generateInviteToken } = require('../lib/invite_tokens');

try {
    const token = generateInviteToken();
    console.log('\nSUCCESS! New Invite Token Generated:');
    console.log('==========================================');
    console.log(token);
    console.log('==========================================\n');
} catch (err) {
    console.error('Error generating token:', err.message);
    process.exit(1);
}
