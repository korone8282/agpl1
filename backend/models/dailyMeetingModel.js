const mongoose = require('mongoose');

const MEETING_STEP_KEYS = [
    'verify-data',
    'pouch-stock',
    'pouch-match',
    'fg-stock',
    'export-data',
    'container-analytics',
    'purchase-planner'
];

const stepEntrySchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            enum: MEETING_STEP_KEYS
        },
        status: {
            type: String,
            enum: ['pending', 'done', 'skipped'],
            default: 'pending'
        },
        hidden: {
            type: Boolean,
            default: false
        },
        updatedAt: {
            type: Date,
            default: null
        }
    },
    { _id: false }
);

const dailyMeetingSchema = new mongoose.Schema(
    {
        dateKey: {
            type: String,
            required: true,
            unique: true,
            index: true // YYYY-MM-DD (IST)
        },
        steps: {
            type: [stepEntrySchema],
            default: () =>
                MEETING_STEP_KEYS.map((key) => ({
                    key,
                    status: 'pending',
                    hidden: false,
                    updatedAt: null
                }))
        },
        notes: {
            type: String,
            default: '',
            trim: true
        },
        status: {
            type: String,
            enum: ['in_progress', 'completed'],
            default: 'in_progress'
        },
        startedAt: {
            type: Date,
            default: null
        },
        completedAt: {
            type: Date,
            default: null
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

dailyMeetingSchema.statics.STEP_KEYS = MEETING_STEP_KEYS;

module.exports = mongoose.model('DailyMeeting', dailyMeetingSchema);
