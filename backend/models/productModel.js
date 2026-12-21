const mongoose = require('mongoose');

const pouchMonthSchema = new mongoose.Schema({
    month: {
        type: String,
        required: true
    },
    stock: {
        type: Number,
        default: 0,
    },
    prevBalance: {
        type: Number,
        default: 0,
    },
    remain: {
        type: Number,
        default: 0,
    },
    entries: [{
        date: {
            type: String,
        },
        quantity: {
            type: Number,
            default: 0,
        },
    }],
}, { _id: false });

const productSchema = new mongoose.Schema({
    buyer:{
        type: String,
        required : true,
    },
    name:{
        type: String,
        required : true,
    },
    pouchType: {
        type: String,
        enum: ['exclusive', 'universal'],
        default: 'exclusive'
    },
    packSize: {
        type: String,
        default: ''
    },
    universalPouchName: {
        type: String,
        default: ''
    },
    processingCostPerPouch: {
        type: Number,
        default: 0,
        min: 0
    },
    revenueChannel: {
        type: String,
        enum: ['Export', 'Domestic'],
        default: 'Export'
    },
    pouches:[pouchMonthSchema],
    yearlyPouches: {
        type: Map,
        of: [pouchMonthSchema],
        default: {}
    },
    dispatched:[{
        month:{
            type: String,
            required : true
        },
        dispatch:{
            type: Number,
            default: 0,
        },
        balance:{
            type: Number,
            default: 0,
        },
    }],
    createdAt: {
        type: Date,
        default: Date.now(),
    },
})

module.exports = mongoose.model('Product',productSchema); 