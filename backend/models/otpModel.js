const mongoose = require('mongoose');
const mailSender = require('../utils/nodeMailer');

const otpSchema = new mongoose.Schema({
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
        await mailSender(email, "OTP Verification Email", otp);
    } catch (error) {
        console.log("Error while sending OTP mail:", error.message);
        throw error;
    }
}

otpSchema.pre("save", async function () {
    await sendMail(this.email, this.otp);
});

module.exports = mongoose.model('OtpModel', otpSchema);
