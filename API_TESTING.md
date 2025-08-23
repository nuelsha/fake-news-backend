# API Testing Guide

## Quick Start

1. **Start the server**:
   \`\`\`bash
   npm run dev
   \`\`\`

2. **Seed the database with sample data**:
   \`\`\`bash
   npm run seed
   \`\`\`

3. **Test the API endpoints using the examples below**

## Sample Login Credentials

After seeding, you can use these credentials:

- Email: `john@example.com` | Password: `password123`
- Email: `jane@example.com` | Password: `password123`
- Email: `bob@example.com` | Password: `password123`

## API Endpoints Testing

### 1. Health Check

\`\`\`bash
curl -X GET http://localhost:3000/test/health
\`\`\`

### 2. Register a New User

\`\`\`bash
curl -X POST http://localhost:3000/register \
 -H "Content-Type: application/json" \
 -d '{
"username": "testuser",
"email": "test@example.com",
"password": "password123"
}'
\`\`\`

### 3. Login

\`\`\`bash
curl -X POST http://localhost:3000/login \
 -H "Content-Type: application/json" \
 -d '{
"email": "john@example.com",
"password": "password123"
}'
\`\`\`

**Save the token from the response for authenticated requests!**

### 4. Get User Profile

\`\`\`bash
curl -X GET http://localhost:3000/profile \
 -H "Authorization: Bearer YOUR_JWT_TOKEN"
\`\`\`

### 5. Get All Data Items

\`\`\`bash
curl -X GET http://localhost:3000/data \
 -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiI2OGE5YzczNTQ0YzIwODNiZTRlNWQ0ZjAiLCJlbWFpbCI6InRlc3RAZXhhbXBsZS5jb20iLCJpYXQiOjE3NTU5NTcwNDUsImV4cCI6MTc1NjA0MzQ0NX0.sJEG_0j3xE-RlI0dyPDmnAEqeQVi6p7OBc8mFAafwNU"
\`\`\`

### 6. Get Data Items with Pagination and Search

\`\`\`bash
curl -X GET "http://localhost:3000/data?page=1&limit=5&sortBy=totalVotes&sortOrder=desc&search=node" \
 -H "Authorization: Bearer YOUR_JWT_TOKEN"
\`\`\`

### 7. Create a New Data Item

\`\`\`bash
curl -X POST http://localhost:3000/data \
 -H "Content-Type: application/json" \
 -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiI2OGE5YzczNTQ0YzIwODNiZTRlNWQ0ZjAiLCJlbWFpbCI6InRlc3RAZXhhbXBsZS5jb20iLCJpYXQiOjE3NTU5NTcwNDUsImV4cCI6MTc1NjA0MzQ0NX0.sJEG_0j3xE-RlI0dyPDmnAEqeQVi6p7OBc8mFAafwNU" \
 -d '{
"title": "My New Article",
"description": "This is a test article",
"content": "This is the full content of my test article..."
}'
\`\`\`

### 8. Vote on a Data Item

\`\`\`bash

# Get an item ID from the /data endpoint first, then:

curl -X POST http://localhost:3000/vote \
 -H "Content-Type: application/json" \
 -H "Authorization: Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiI2OGE5YzczNTQ0YzIwODNiZTRlNWQ0ZjAiLCJlbWFpbCI6InRlc3RAZXhhbXBsZS5jb20iLCJpYXQiOjE3NTU5NTcwNDUsImV4cCI6MTc1NjA0MzQ0NX0.sJEG_0j3xE-RlI0dyPDmnAEqeQVi6p7OBc8mFAafwNU" \
 -d '{
"itemId": "68a9c81344c2083be4e5d4f8",
"voteType": "upvote"
}'
\`\`\`

### 9. Get Your Voting History

\`\`\`bash
curl -X GET http://localhost:3000/my-votes \
 -H "Authorization: Bearer YOUR_JWT_TOKEN"
\`\`\`

### 10. Get API Statistics

\`\`\`bash
curl -X GET http://localhost:3000/test/stats
\`\`\`

## Testing Workflow

1. **Register** a new user or **login** with sample credentials
2. **Copy the JWT token** from the login response
3. **Replace `YOUR_JWT_TOKEN`** in the examples above
4. **Test data operations**: create, read, update, delete
5. **Test voting**: upvote/downvote items (not your own)
6. **Check statistics** to see the data changes

## Error Testing

Try these to test error handling:

\`\`\`bash

# Invalid token

curl -X GET http://localhost:3000/data \
 -H "Authorization: Bearer invalid_token"

# Missing required fields

curl -X POST http://localhost:3000/register \
 -H "Content-Type: application/json" \
 -d '{"username": "test"}'

# Vote on non-existent item

curl -X POST http://localhost:3000/vote \
 -H "Content-Type: application/json" \
 -H "Authorization: Bearer YOUR_JWT_TOKEN" \
 -d '{
"itemId": "507f1f77bcf86cd799439011",
"voteType": "upvote"
}'
