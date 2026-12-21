const mongoose = require('mongoose');
const mailSender = require('../utils/nodeMailer');

const verifyOtpSchema = new mongoose.Schema({
    email: {
        type: String,
        required: true
    },
    otp: {
        type: String,
        required: true,
    },
    createdAt: {
        type: Date,
        default: Date.now,
        expires: 300,
    },
});

async function sendMail(email, otp) {
    try {
        await mailSender(email, "Email Verification", otp);
    } catch (error) {
        console.log("Error while sending verification mail:", error.message);
        throw error;
    }
}

verifyOtpSchema.pre("save", async function () {
    await sendMail(this.email, this.otp);
});

module.exports = mongoose.model('VerfiyOtpModel', verifyOtpSchema);
