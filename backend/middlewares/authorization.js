const User = require('../models/userModel');
const jwt = require("jsonwebtoken");
const { isAdminUser, resolveUserRole } = require('../utils/roles');
require("dotenv").config();

//authentication
exports.authorization = async(req,res,next)=>{
try{
    const authHeader = req.header("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();

    if(!token){
        res.status(401).json({
            success:false,
            message:"No authentication token provided",
            data:"no token"
        });
        return;
    }

try{    
    //return payload of user
        const data =  jwt.verify(token,process.env.JWT_SECRET);
        const foundUser = await User.findById(data.id).select("-password");
        if (!foundUser) {
            return res.status(401).json({
                success: false,
                message: "User account no longer exists",
                data: "invalid user"
            });
        }
        req.user = foundUser;

}catch(e){
    res.status(401).json({
        message:e.message || "Invalid or expired token",
        success:false,
        data:"invalid token"
    });
    
     return;
}

next();
}catch(e){
    console.log(e);
    res.status(500).json({
        success:false,
        data:"error",
        message:e.message
    });
}
}

//authorization
exports.authAdmin = (req,res,next) =>{
    if(req.user && isAdminUser(req.user)){
        next();
    }
    else{
        res.status(403).json({
            success:false,
            message:"Not authorized as an Admin"
        })
    }
}

//role-based authorization helper
exports.authorizeRoles = (...allowedRoles) => (req, res, next) => {
    if (!req.user) {
        return res.status(401).json({ success: false, message: "Authentication required" });
    }
    const role = resolveUserRole(req.user);
    if (role === 'Admin' || allowedRoles.includes(role)) {
        return next();
    }
    return res.status(403).json({
        success: false,
        message: `Access denied for role: ${role}`
    });
}