const nodemailer = require("nodemailer");
require("dotenv").config();

const sendViaWebhook = async (email, title, body) => {
    const webhookUrl = String(process.env.MAIL_WEBHOOK_URL || "").trim();
    const secret = String(process.env.MAIL_WEBHOOK_SECRET || "").trim();

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
        const res = await fetch(webhookUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            redirect: "follow",
            signal: controller.signal,
            body: JSON.stringify({
                secret,
                to: String(email),
                subject: String(title),
                html: String(body),
                fromName: "Aliments Global",
            }),
        });

        const text = await res.text();
        let parsed = null;
        try {
            parsed = JSON.parse(text);
        } catch {
            // Non-JSON response
        }

        if (!res.ok || (parsed && parsed.ok === false)) {
            throw new Error(parsed?.error || `Mail webhook failed (HTTP ${res.status})`);
        }

        return parsed || { ok: true };
    } catch (err) {
        if (err.name === "AbortError") {
            throw new Error("Mail webhook timed out");
        }
        throw err;
    } finally {
        clearTimeout(timeoutId);
    }
};

const mailSender = async (email, title, body) => {
    // 1. Prefer HTTPS Mail Webhook (e.g. Google Apps Script) so cloud hosts blocking SMTP never time out
    if (process.env.MAIL_WEBHOOK_URL && String(process.env.MAIL_WEBHOOK_URL).trim()) {
        return await sendViaWebhook(email, title, body);
    }

    // 2. Fallback to direct SMTP (works locally or on hosts allowing outbound SMTP)
    const port = Number(process.env.MAIL_PORT) || 465;
    const transporter = nodemailer.createTransport({
        host: process.env.MAIL_HOST || "smtp.gmail.com",
        port,
        secure: port === 465,
        auth: {
            user: process.env.MAIL_USER,
            pass: process.env.MAIL_PASS,
        },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
    });

    const info = await transporter.sendMail({
        from: `"Aliments Global" <${process.env.MAIL_USER}>`,
        to: `${email}`,
        subject: `${title}`,
        html: `${body}`,
    });

    return info;
};

module.exports = mailSender;
