// Field normalization for AI understanding

export const DEGREE_LEVELS = {
    'high school': 'High School',
    'hs': 'High School',
    'secondary': 'High School',
    '12th': 'High School',

    'bachelor': "Bachelor's",
    'bachelors': "Bachelor's",
    'undergraduate': "Bachelor's",
    'ug': "Bachelor's",
    'btech': "Bachelor's",
    'bsc': "Bachelor's",
    'ba': "Bachelor's",
    'bba': "Bachelor's",
    'be': "Bachelor's",

    'master': "Master's",
    'masters': "Master's",
    'postgraduate': "Master's",
    'pg': "Master's",
    'mtech': "Master's",
    'msc': "Master's",
    'ma': "Master's",
    'ms': "Master's",

    'mba': 'MBA',

    'phd': 'PhD',
    'doctorate': 'PhD',
    'doctoral': 'PhD',
};

export const FIELDS_OF_STUDY = {
    // Computer Science & IT
    'cs': 'Computer Science',
    'computer science': 'Computer Science',
    'computing': 'Computer Science',
    'it': 'Information Technology',
    'information technology': 'Information Technology',
    'software': 'Software Engineering',
    'software engineering': 'Software Engineering',
    'ai': 'Artificial Intelligence',
    'artificial intelligence': 'Artificial Intelligence',
    'ml': 'Machine Learning',
    'machine learning': 'Machine Learning',
    'data science': 'Data Science',
    'ds': 'Data Science',
    'cyber security': 'Cybersecurity',
    'cybersecurity': 'Cybersecurity',

    // Engineering
    'mechanical': 'Mechanical Engineering',
    'mech': 'Mechanical Engineering',
    'mechanical engineering': 'Mechanical Engineering',
    'electrical': 'Electrical Engineering',
    'ee': 'Electrical Engineering',
    'electrical engineering': 'Electrical Engineering',
    'civil': 'Civil Engineering',
    'civil engineering': 'Civil Engineering',
    'chemical': 'Chemical Engineering',
    'chemical engineering': 'Chemical Engineering',
    'aerospace': 'Aerospace Engineering',
    'aerospace engineering': 'Aerospace Engineering',

    // Business
    'business': 'Business Administration',
    'management': 'Business Management',
    'finance': 'Finance',
    'accounting': 'Accounting',
    'marketing': 'Marketing',
    'economics': 'Economics',
    'econ': 'Economics',

    // Sciences
    'biology': 'Biology',
    'bio': 'Biology',
    'chemistry': 'Chemistry',
    'chem': 'Chemistry',
    'physics': 'Physics',
    'mathematics': 'Mathematics',
    'math': 'Mathematics',
    'maths': 'Mathematics',

    // Healthcare
    'medicine': 'Medicine',
    'mbbs': 'Medicine',
    'nursing': 'Nursing',
    'pharmacy': 'Pharmacy',
    'public health': 'Public Health',

    // Other
    'psychology': 'Psychology',
    'law': 'Law',
    'architecture': 'Architecture',
    'design': 'Design',
    'arts': 'Arts',
    'humanities': 'Humanities',
};

export const COUNTRIES = {
    'us': { code: 'US', name: 'United States' },
    'usa': { code: 'US', name: 'United States' },
    'united states': { code: 'US', name: 'United States' },
    'america': { code: 'US', name: 'United States' },

    'uk': { code: 'UK', name: 'United Kingdom' },
    'united kingdom': { code: 'UK', name: 'United Kingdom' },
    'britain': { code: 'UK', name: 'United Kingdom' },
    'england': { code: 'UK', name: 'United Kingdom' },

    'canada': { code: 'CA', name: 'Canada' },
    'ca': { code: 'CA', name: 'Canada' },

    'germany': { code: 'DE', name: 'Germany' },
    'de': { code: 'DE', name: 'Germany' },

    'australia': { code: 'AU', name: 'Australia' },
    'aus': { code: 'AU', name: 'Australia' },
    'au': { code: 'AU', name: 'Australia' },

    'netherlands': { code: 'NL', name: 'Netherlands' },
    'holland': { code: 'NL', name: 'Netherlands' },
    'nl': { code: 'NL', name: 'Netherlands' },

    'ireland': { code: 'IE', name: 'Ireland' },
    'ie': { code: 'IE', name: 'Ireland' },

    'france': { code: 'FR', name: 'France' },
    'fr': { code: 'FR', name: 'France' },

    'singapore': { code: 'SG', name: 'Singapore' },
    'sg': { code: 'SG', name: 'Singapore' },

    'new zealand': { code: 'NZ', name: 'New Zealand' },
    'nz': { code: 'NZ', name: 'New Zealand' },
};

export const FUNDING_TYPES = {
    'self': 'Self-funded',
    'self funded': 'Self-funded',
    'self-funded': 'Self-funded',
    'own': 'Self-funded',
    'personal': 'Self-funded',

    'scholarship': 'Scholarship',
    'scholarships': 'Scholarship',

    'loan': 'Loan',
    'loans': 'Loan',
    'education loan': 'Loan',

    'mixed': 'Mixed',
    'both': 'Mixed',
    'combination': 'Mixed',
};

export const EXAM_STATUS = {
    'not started': 'Not Started',
    'not': 'Not Started',
    'no': 'Not Started',
    'none': 'Not Started',

    'booked': 'Booked',
    'scheduled': 'Booked',
    'registered': 'Booked',

    'done': 'Completed',
    'completed': 'Completed',
    'finished': 'Completed',
    'gave': 'Completed',
    'taken': 'Completed',

    'not required': 'Not Required',
    'na': 'Not Required',
    'n/a': 'Not Required',
};

// Normalize field of study
export const normalizeField = (input: string): string => {
    const lower = input.toLowerCase().trim();
    return (FIELDS_OF_STUDY as any)[lower] || input;
};

// Normalize degree level
export const normalizeDegreeLevel = (input: string): string => {
    const lower = input.toLowerCase().trim();
    return (DEGREE_LEVELS as any)[lower] || input;
};

// Normalize countries
export const normalizeCountries = (input: string): string[] => {
    const parts = input.split(',').map(c => c.trim().toLowerCase());
    const codes: string[] = [];

    parts.forEach(part => {
        if ((COUNTRIES as any)[part]) {
            codes.push((COUNTRIES as any)[part].code);
        }
    });

    return codes.length > 0 ? codes : ['US']; // Default to US if no match
};

// Normalize funding type
export const normalizeFunding = (input: string): string => {
    const lower = input.toLowerCase().trim();
    return (FUNDING_TYPES as any)[lower] || 'Self-funded';
};

// Normalize exam status
export const normalizeExamStatus = (input: string): string => {
    const lower = input.toLowerCase().trim();
    return (EXAM_STATUS as any)[lower] || 'Not Started';
};

// Extract budget range
export const parseBudgetRange = (input: string): { min: number; max: number } => {
    // Remove currency symbols and commas
    const cleaned = input.replace(/[$,£€₹]/g, '');

    // Try to find range pattern like "20k-30k" or "20000-30000"
    const rangeMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k?\s*[-to]\s*(\d+(?:\.\d+)?)\s*k?/i);

    if (rangeMatch) {
        const min = parseFloat(rangeMatch[1]) * (rangeMatch[1].toLowerCase().includes('k') || cleaned.toLowerCase().includes('k') ? 1000 : 1);
        const max = parseFloat(rangeMatch[2]) * (rangeMatch[2].toLowerCase().includes('k') || cleaned.toLowerCase().includes('k') ? 1000 : 1);
        return { min, max };
    }

    // Try single value like "25k" or "25000"
    const singleMatch = cleaned.match(/(\d+(?:\.\d+)?)\s*k?/i);
    if (singleMatch) {
        const value = parseFloat(singleMatch[1]) * (singleMatch[0].toLowerCase().includes('k') ? 1000 : 1);
        return { min: value * 0.8, max: value * 1.2 }; // +/- 20%
    }

    // Default
    return { min: 20000, max: 40000 };
};

// Extract year from various formats
export const parseYear = (input: string): number => {
    const match = input.match(/\d{4}/);
    if (match) {
        return parseInt(match[0]);
    }
    return new Date().getFullYear();
};

// Extract GPA
export const parseGPA = (input: string): { gpa: number | null; scale: string } => {
    if (!input) return { gpa: null, scale: '4.0' };

    const cleaned = input.replace(/[^\d.]/g, '');
    const value = parseFloat(cleaned);

    if (isNaN(value)) return { gpa: null, scale: '4.0' };

    // Determine scale
    if (value <= 4.5) return { gpa: value, scale: '4.0' };
    if (value <= 10) return { gpa: value, scale: '10.0' };
    return { gpa: value, scale: '100' }; // Percentage
};
