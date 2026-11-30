// Optional email. If EMAIL_* variables are missing, emails are skipped (and in
// development the content is printed to the console so you can test flows).
const nodemailer = require('nodemailer');
const env = require('../config/env');

const configured = env.email.host && env.email.user && env.email.pass;
const transporter = configured
  ? nodemailer.createTransport({
      host: env.email.host,
      port: env.email.port,
      secure: env.email.port === 465,
      auth: { user: env.email.user, pass: env.email.pass },
    })
  : null;

async function sendMail({ to, subject, text }) {
  if (!transporter) {
    if (!env.isProd) console.log(`[mail disabled] To: ${to}\nSubject: ${subject}\n${text}`);
    return false;
  }
  await transporter.sendMail({ from: `StockFlow <${env.email.user}>`, to, subject, text });
  return true;
}

module.exports = { sendMail, mailConfigured: Boolean(configured) };
