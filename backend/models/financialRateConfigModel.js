const mongoose = require('mongoose');

const packSizeRateSchema = new mongoose.Schema(
    {
        packSize: { type: Number, required: true },
        rate: { type: Number, default: null, min: 0 }
    },
    { _id: false }
);

const productOverrideSchema = new mongoose.Schema(
    {
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
        buyer: { type: String, default: '', trim: true },
        productName: { type: String, required: true, trim: true },
        packSize: { type: Number, default: null },
        rate: { type: Number, required: true, min: 0 }
    },
    { _id: false }
);

const buyerProcessingRateSchema = new mongoose.Schema(
    {
        buyer: { type: String, required: true, trim: true },
        rate: { type: Number, default: null, min: 0 },
        channel: { type: String, enum: ['Export', 'Domestic'], default: 'Export' }
    },
    { _id: false }
);

const productProcessingOverrideSchema = new mongoose.Schema(
    {
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', default: null },
        buyer: { type: String, default: '', trim: true },
        productName: { type: String, required: true, trim: true },
        packSize: { type: Number, default: null },
        rate: { type: Number, required: true, min: 0 },
        channel: { type: String, enum: ['Export', 'Domestic'], default: 'Export' }
    },
    { _id: false }
);

const financialRateConfigSchema = new mongoose.Schema(
    {
        key: { type: String, default: 'GLOBAL', unique: true },
        // Processing Cost per Pouch (Revenue) -> By Buyer + Product Exceptions
        buyerProcessingRates: [buyerProcessingRateSchema],
        productProcessingOverrides: [productProcessingOverrideSchema],
        // Pouch Cost per Pouch -> By Pack Size + Product Exceptions
        packSizeRates: [packSizeRateSchema],
        productOverrides: [productOverrideSchema],
        updatedBy: { type: String, default: '' }
    },
    { timestamps: true }
);

module.exports = mongoose.model('FinancialRateConfig', financialRateConfigSchema);
