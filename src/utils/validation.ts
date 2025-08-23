export const validateEmail = (email: string): boolean => {
  const emailRegex = /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/
  return emailRegex.test(email)
}

export const validatePassword = (password: string): { isValid: boolean; message?: string } => {
  if (password.length < 6) {
    return { isValid: false, message: "Password must be at least 6 characters long" }
  }

  if (password.length > 128) {
    return { isValid: false, message: "Password cannot exceed 128 characters" }
  }

  return { isValid: true }
}

export const validateUsername = (username: string): { isValid: boolean; message?: string } => {
  if (username.length < 3) {
    return { isValid: false, message: "Username must be at least 3 characters long" }
  }

  if (username.length > 30) {
    return { isValid: false, message: "Username cannot exceed 30 characters" }
  }

  // Check for valid characters (alphanumeric, underscore, hyphen)
  const usernameRegex = /^[a-zA-Z0-9_-]+$/
  if (!usernameRegex.test(username)) {
    return { isValid: false, message: "Username can only contain letters, numbers, underscores, and hyphens" }
  }

  return { isValid: true }
}
