# Backend App with Authentication, Data Management, and Voting System

A Node.js + TypeScript backend application that provides a secure API for user authentication, data retrieval, and voting functionality.

## Features

- 🔐 **User Authentication**: Secure registration and login with JWT tokens
- 🛡️ **Protected Routes**: Middleware-based route protection
- 📊 **Data Management**: CRUD operations for data items
- 🗳️ **Voting System**: Upvote/downvote functionality
- 🔒 **Security**: Password hashing with bcryptjs

## Tech Stack

- **Runtime**: Node.js with TypeScript
- **Framework**: Express.js
- **Database**: MongoDB with Mongoose ODM
- **Authentication**: JWT (JSON Web Tokens)
- **Security**: bcryptjs for password hashing

## Quick Start

1. **Install dependencies**:
   \`\`\`bash
   npm install
   \`\`\`

2. **Set up environment variables**:
   \`\`\`bash
   cp .env.example .env
   # Edit .env with your MongoDB URI and JWT secret
   \`\`\`

3. **Run in development mode**:
   \`\`\`bash
   npm run dev
   \`\`\`

4. **Build for production**:
   \`\`\`bash
   npm run build
   npm start
   \`\`\`

## API Endpoints

| Endpoint | Method | Protected | Description |
|----------|--------|-----------|-------------|
| `/register` | POST | ❌ | Create a new user |
| `/login` | POST | ❌ | Login and get JWT token |
| `/data` | GET | ✅ | Get all data items |
| `/vote` | POST | ✅ | Vote on a data item |

## Example Usage

### Register a new user
\`\`\`bash
curl -X POST http://localhost:3000/register \
  -H "Content-Type: application/json" \
  -d '{"username":"nuel","email":"nuel@example.com","password":"mypassword123"}'
\`\`\`

### Login
\`\`\`bash
curl -X POST http://localhost:3000/login \
  -H "Content-Type: application/json" \
  -d '{"email":"nuel@example.com","password":"mypassword123"}'
\`\`\`

### Get data (requires token)
\`\`\`bash
curl -X GET http://localhost:3000/data \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
\`\`\`

### Vote on an item (requires token)
\`\`\`bash
curl -X POST http://localhost:3000/vote \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{"itemId":"item_id_here","voteType":"upvote"}'
\`\`\`

## Project Structure

\`\`\`
backend-app/
├─ src/
│  ├─ index.ts             # Entry point
│  ├─ config.ts            # Configuration
│  ├─ models/              # Database models
│  ├─ routes/              # API routes
│  │  ├─ auth.ts           # Authentication routes
│  │  └─ data.ts           # Data and voting routes
│  ├─ middleware/          # Custom middleware
│  │  └─ auth.ts           # JWT verification
├─ package.json
├─ tsconfig.json
└─ README.md
\`\`\`

## Environment Variables

- `MONGODB_URI`: MongoDB connection string
- `JWT_SECRET`: Secret key for JWT token signing
- `JWT_EXPIRES_IN`: Token expiration time (default: 24h)
- `PORT`: Server port (default: 3000)
