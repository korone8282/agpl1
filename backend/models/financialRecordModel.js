const mongoose = require('mongoose');

const financialRecordSchema = new mongoose.Schema(
    {
        year: {
            type: Number,
            required: true,
            min: 2000,
            max: 2100
        },
        month: {
            type: Number,
            required: true,
            min: 1,
            max: 12
        },
        revenue: {
            export: { type: Number, default: 0, min: 0 },
            domestic: { type: Number, default: 0, min: 0 }
        },
        packaging: {
            primary: { type: Number, default: 0, min: 0 },
            secondary: { type: Number, default: 0, min: 0 }
        },
        rm: {
            production: { type: Number, default: 0, min: 0 },
            rnd: { type: Number, default: 0, min: 0 },
            pantry: { type: Number, default: 0, min: 0 }
        },
        salary: {
            staff: { type: Number, default: 0, min: 0 },
            workers: { type: Number, default: 0, min: 0 }
        },
        rent: { type: Number, default: 0, min: 0 },
        electricity: { type: Number, default: 0, min: 0 },
        gas: { type: Number, default: 0, min: 0 },
        wastage: {
            fg: { type: Number, default: 0, min: 0 },
            pouch: { type: Number, default: 0, min: 0 },
            packingMat: { type: Number, default: 0, min: 0 },
            wastageKgCost: { type: Number, default: 0, min: 0 }
        },
        misc: { type: Number, default: 0, min: 0 },
        miscNote: { type: String, default: '', trim: true },
        festivities: {
            bonus: { type: Number, default: 0, min: 0 },
            gifts: { type: Number, default: 0, min: 0 },
            food: { type: Number, default: 0, min: 0 }
        },
        maintenance: { type: Number, default: 0, min: 0 },
        maintenanceNote: { type: String, default: '', trim: true },
        pouchesProducedOverride: { type: Number, default: null, min: 0 },
        updatedBy: { type: String, default: '' }
    },
    {
        timestamps: true
    }
);

financialRecordSchema.index({ year: 1, month: 1 }, { unique: true });

module.exports = mongoose.model('FinancialRecord', financialRecordSchema);
