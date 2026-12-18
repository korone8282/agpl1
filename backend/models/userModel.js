const mongoose = require('mongoose');
const { SCHEMA_ALLOWED_ROLES } = require('../utils/roles');

const userSchema = new mongoose.Schema({
    fname:{
        type: String,
        required : true,
    },
    email:{
        type: String,
        required : true,
        unique:true
    },
    password:{
        type: String,
        required:true,
    },
    confirmPassword:{
        type: String,
    },
    image:{
        type:String,
    },
    dob:{
        type: Date,
    },
    gender:{
        type:String,
    },
    about:{
        type:String,
    },
    role:{
        type: String,
        enum: SCHEMA_ALLOWED_ROLES,
        default: 'Executive',
    },
    isAdmin:{
        type:Boolean,
        required:true,
        default:false,
    }
},
{timestamps:true})

module.exports =  mongoose.model('User',userSchema);

