const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const User = require("../models/User");
const { validCredentials, validRegistration, duplicateEmail } = require("../middleware/apiOperationalSafety");

// ====================
// Generate JWT
// ====================
const generateToken = (userId) => {
  return jwt.sign(
    { userId },
    process.env.JWT_SECRET,
    {
      expiresIn: "7d",
    }
  );
};

// ====================
// Register User
// ====================
const registerUser = async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      organization,
    } = req.body || {};

    // Validate required fields
    if (!validRegistration(req.body)) {
      return res.status(400).json({
        success: false,
        message: "Valid name, email and password are required",
      });
    }

    // Validate password length
    if (password.length < 6 || Buffer.byteLength(password, "utf8") > 72) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 6 characters and at most 72 UTF-8 bytes",
      });
    }

    // Normalize email
    const normalizedEmail = email.toLowerCase().trim();

    // Check existing user
    const existingUser = await User.findOne({
      email: normalizedEmail,
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "User with this email already exists",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 12);

    // Public registration ALWAYS creates CUSTOMER
    // Admin and other operational roles must be assigned
    // through controlled admin functionality.
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      organization: organization
        ? organization.trim()
        : "",
      role: "CUSTOMER",
    });

    // Generate JWT
    const token = generateToken(user._id);

    return res.status(201).json({
      success: true,
      message: "User registered successfully",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        organization: user.organization,
        role: user.role,
      },
    });
  } catch (error) {
    if (duplicateEmail(error)) return res.status(409).json({ success: false, message: "User with this email already exists" });
    console.error("Registration failed");

    return res.status(500).json({
      success: false,
      message: "Server error during registration",
    });
  }
};

// ====================
// Login User
// ====================
const loginUser = async (req, res) => {
  try {
    const {
      email,
      password,
    } = req.body || {};

    // Validate required fields
    if (!validCredentials(req.body)) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    // Normalize email
    const normalizedEmail = email.toLowerCase().trim();

    // Find user
    const user = await User.findOne({
      email: normalizedEmail,
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Compare password
    const passwordMatch = await bcrypt.compare(
      password,
      user.password
    );

    if (!passwordMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Generate JWT
    const token = generateToken(user._id);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        organization: user.organization,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Login failed");

    return res.status(500).json({
      success: false,
      message: "Server error during login",
    });
  }
};

// ====================
// Export Controllers
// ====================
module.exports = {
  registerUser,
  loginUser,
};