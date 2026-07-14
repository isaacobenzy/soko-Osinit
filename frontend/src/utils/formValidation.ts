export const PATTERNS = {
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  PHONE: /^[\d\s\-+()]{7,20}$/,
  USERNAME: /^[a-zA-Z0-9._-]{2,30}$/,
  URL: /^https?:\/\/.+/,
  SPECIAL_CHARS: /[!@#$%^&*(),.?":{}|<>]/g,
};

export function validateEmail(email: string) {
  if (!email) return { valid: true, error: null as string | null };
  const trimmed = email.trim();
  if (trimmed.length < 5 || trimmed.length > 254) return { valid: false, error: 'Email must be between 5 and 254 characters' };
  if (!PATTERNS.EMAIL.test(trimmed)) return { valid: false, error: 'Invalid email format' };
  return { valid: true, error: null as string | null };
}

export function validatePhone(phone: string, _countryCode = '+1') {
  if (!phone) return { valid: true, error: null as string | null };
  const trimmed = phone.trim();
  if (trimmed.length < 7 || trimmed.length > 20) return { valid: false, error: 'Phone must be between 7 and 20 characters' };
  if (!PATTERNS.PHONE.test(trimmed)) return { valid: false, error: 'Invalid phone format' };
  const digitCount = (trimmed.match(/\d/g) || []).length;
  if (digitCount < 7) return { valid: false, error: 'Phone must contain at least 7 digits' };
  return { valid: true, error: null as string | null };
}

export function validateUsername(username: string) {
  if (!username) return { valid: false, error: 'Username is required' };
  const trimmed = username.trim();
  if (trimmed.length < 2) return { valid: false, error: 'Username must be at least 2 characters' };
  if (trimmed.length > 30) return { valid: false, error: 'Username must be at most 30 characters' };
  if (!PATTERNS.USERNAME.test(trimmed)) {
    return { valid: false, error: 'Username can only contain letters, numbers, dots, hyphens, and underscores' };
  }
  return { valid: true, error: null as string | null };
}

export function validateInvestigationForm(formData: any) {
  const errors: Record<string, string> = {};
  const usernameValidation = validateUsername(formData.username);
  if (!usernameValidation.valid) errors.username = usernameValidation.error as string;
  if (formData.email) {
    const emailValidation = validateEmail(formData.email);
    if (!emailValidation.valid) errors.email = emailValidation.error as string;
  }
  if (formData.phone) {
    const phoneValidation = validatePhone(formData.phone, formData.dialCode);
    if (!phoneValidation.valid) errors.phone = phoneValidation.error as string;
  }
  if (!formData.username && !formData.email && !formData.phone) {
    errors.general = 'Please provide at least a username';
  }
  return { isValid: Object.keys(errors).length === 0, errors };
}

export function sanitizeInput(input: unknown) {
  if (typeof input !== 'string') return input;
  return input.trim().replace(/[<>]/g, '').replace(/javascript:/gi, '').substring(0, 1024);
}

export function normalizePhone(phone: string, countryCode = '+1') {
  if (!phone) return null;
  const digitsOnly = phone.replace(/\D/g, '');
  if (!digitsOnly.startsWith('1') && countryCode === '+1') return `+1${digitsOnly}`;
  return `${countryCode}${digitsOnly}`;
}

export function isTestEmail(email: string) {
  if (!email) return false;
  const testPatterns = ['test@', 'demo@', 'example@', 'temp@', 'fake@', 'noreply@', '@test.com', '@example.com', '@temp.com'];
  const lowerEmail = email.toLowerCase();
  return testPatterns.some((pattern) => lowerEmail.includes(pattern));
}

export function estimateSearchDifficulty(formData: any) {
  let score = 0;
  if (formData.username) {
    const len = String(formData.username).length;
    if (len < 5) score += 3;
    else if (len < 8) score += 2;
    else score += 1;
  }
  if (formData.email) score += 2;
  if (formData.phone) score += 2;
  if (formData.filters?.platforms && formData.filters.platforms.length > 0) score += 1;
  if (formData.filters?.location) score += 1;
  return Math.min(Math.ceil(score), 10);
}

export function estimateScanTime(scanType: string, difficulty: number) {
  const baseTime = scanType === 'light' ? 15 : 60;
  const difficultyMultiplier = 1 + difficulty / 10;
  return Math.round(baseTime * difficultyMultiplier);
}

export function getSearchTips(formData: any) {
  const tips: string[] = [];
  const username = formData.username?.trim();
  if (username && username.length < 4) tips.push('⚠️ Short usernames are very common. Consider adding email or phone for better results.');
  if (username && /^\d+$/.test(username)) tips.push('ℹ️ Numeric usernames are common. Adding platform filters may help narrow results.');
  if (!formData.email && !formData.phone) tips.push('✓ Adding email or phone will significantly speed up the search.');
  if (formData.filters?.platforms?.length === 0) tips.push('✓ Selecting specific platforms will narrow results and reduce scan time.');
  if (formData.filters?.location) tips.push('✓ Location filter applied - this will help find location-specific matches.');
  if (formData.email && isTestEmail(formData.email)) tips.push('⚠️ This appears to be a test email. Results may be limited.');
  return tips;
}

export function formatValidationError(field: string, error: string) {
  const fieldLabels: Record<string, string> = { username: 'Username', email: 'Email', phone: 'Phone', general: 'Form' };
  const label = fieldLabels[field] || field;
  return `${label}: ${error}`;
}

export function hasFormChanges(currentData: any, originalData: any) {
  if (!originalData) return true;
  return (
    currentData.username !== originalData.username ||
    currentData.email !== originalData.email ||
    currentData.phone !== originalData.phone ||
    currentData.dialCode !== originalData.dialCode ||
    currentData.scanType !== originalData.scanType ||
    JSON.stringify(currentData.filters) !== JSON.stringify(originalData.filters)
  );
}

export function extractIdentifiers(formData: any) {
  const identifiers: any[] = [];
  if (formData.username) identifiers.push({ type: 'username', value: formData.username });
  if (formData.email) identifiers.push({ type: 'email', value: formData.email });
  if (formData.phone) identifiers.push({ type: 'phone', value: formData.phone });
  return identifiers;
}

export function generateSearchSummary(formData: any) {
  const parts: string[] = [];
  if (formData.username) parts.push(`username: ${formData.username}`);
  if (formData.email) parts.push(`email: ${formData.email}`);
  if (formData.phone) parts.push(`phone: ${formData.dialCode}${formData.phone}`);
  if (formData.filters?.platforms?.length > 0) parts.push(`platforms: ${formData.filters.platforms.join(', ')}`);
  if (formData.filters?.location) parts.push(`location: ${formData.filters.location}`);
  if (formData.filters?.accountType && formData.filters.accountType !== 'all') parts.push(`type: ${formData.filters.accountType}`);
  if (formData.filters?.verified && formData.filters.verified !== 'all') parts.push(`verified: ${formData.filters.verified}`);
  return parts.join(' | ');
}

const validationUtils = {
  PATTERNS,
  validateEmail,
  validatePhone,
  validateUsername,
  validateInvestigationForm,
  sanitizeInput,
  normalizePhone,
  isTestEmail,
  estimateSearchDifficulty,
  estimateScanTime,
  getSearchTips,
  formatValidationError,
  hasFormChanges,
  extractIdentifiers,
  generateSearchSummary,
};

export default validationUtils;

