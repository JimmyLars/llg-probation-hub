// Editable content for the Agent Portal. Change here and push to main to update.

// LLG Staff directory. photo: path under /public, or null for an initials placeholder.
// email: null shows "Email to be confirmed" (never invent contact details).
export const STAFF = [
  { name: 'Syd', title: 'Director of Operations', email: 'admin@larsenlifegroup.com', photo: '/headshots/syd.jpg' },
  { name: 'Sara', title: 'Hiring & Training Manager', email: 'sara@larsenlifegroup.com', photo: '/headshots/sara.jpg' },
  { name: 'Jim Larsen', title: 'CEO', email: 'jim@larsenlifegroup.com', photo: '/headshots/jim.jpg' },
]

// HELP page. askJimUrl: the AskJimLarsen AI Mentor link (ChatGPT). null shows "link coming soon".
export const HELP = {
  askJimUrl: null,
  humanSupportUrl: 'https://www.larsenlifegroup.com/help',
}

// Options for the daily report.
export const SKILLSETS = ['Setting the appointment', 'Locking down the appointment', 'Closing the appointment', 'Field underwriting']
