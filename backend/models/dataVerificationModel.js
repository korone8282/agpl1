const mongoose = require('mongoose');

const SHIFT_STATUS_ENUM = ['unverified', 'verified', 'missing', 'holiday', null];

const dataVerificationSchema = new mongoose.Schema(
    {
        dateKey: {
            type: String,
            required: true,
            unique: true,
            index: true // YYYY-MM-DD
        },
        year: {
            type: Number,
            required: true,
            index: true
        },
        month: {
            type: Number,
            required: true,
            index: true // 1-12
        },
        day: {
            type: Number,
            required: true // 1-31
        },
        Filling: {
            Day: { type: String, enum: SHIFT_STATUS_ENUM, default: null },
            Night: { type: String, enum: SHIFT_STATUS_ENUM, default: null }
        },
        Kitchen: {
            Day: { type: String, enum: SHIFT_STATUS_ENUM, default: null },
            Night: { type: String, enum: SHIFT_STATUS_ENUM, default: null }
        },
        remarks: {
            type: String,
            default: '',
            trim: true
        },
        updatedBy: {
            type: String,
            default: '',
            trim: true
        }
    },
    {
        timestamps: true
    }
);

dataVerificationSchema.index({ year: 1, month: 1, day: 1 });

module.exports = mongoose.model('DataVerification', dataVerificationSchema);
