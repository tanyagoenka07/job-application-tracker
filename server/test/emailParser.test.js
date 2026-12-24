import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEmail } from '../src/emailParser.js';

const cases = [
  ['LinkedIn confirmation', {
    from: 'LinkedIn <jobs-noreply@linkedin.com>', subject: 'Tanya, your application was sent to Northwind Labs',
    text: 'Your application was sent to Northwind Labs\n\nBackend Developer\nNorthwind Labs · Bengaluru, Karnataka, India (On-site)\n\nApplied on December 20, 2026',
  }, { status: 'applied', company: 'Northwind Labs', role: 'Backend Developer', source: 'LinkedIn', location: 'Bengaluru, Karnataka, India (On-site)', confident: true }],
  ['LinkedIn rejection', {
    from: 'LinkedIn <jobs-noreply@linkedin.com>', subject: 'Your application to Software Engineer at Contoso',
    text: 'Your update from Contoso\n\nThank you for your interest in the Software Engineer position at Contoso in Pune, India. Unfortunately, we will not be moving forward with your application, but we appreciate your time.',
  }, { status: 'rejected', company: 'Contoso', role: 'Software Engineer' }],
  ['Greenhouse confirmation', {
    from: 'Fabrikam <no-reply@us.greenhouse-mail.io>', subject: 'Thank you for applying to Fabrikam',
    text: "Hi Tanya,\n\nThank you for applying to the Full Stack Engineer position at Fabrikam. If your profile is a match, our team will invite you to an interview.",
  }, { status: 'applied', company: 'Fabrikam', role: 'Full Stack Engineer', source: 'Company site', confident: true }],
  ['Workday confirmation, company only in the sender', {
    from: 'Woodgrove Workday <woodgrove@myworkday.com>', subject: 'Thank you for your application',
    text: 'Dear Tanya,\nWe have received your application for the position of Associate Software Engineer. Only shortlisted candidates will be contacted for an interview.',
  }, { status: 'applied', company: 'Woodgrove', role: 'Associate Software Engineer' }],
  ['Indeed', {
    from: 'Indeed Apply <indeedapply@indeed.com>', subject: 'Indeed Application: React Developer',
    text: 'Application submitted\nReact Developer\nTailspin - Gurgaon, Haryana\nThe following items were sent to Tailspin. Good luck!',
  }, { status: 'applied', company: 'Tailspin', role: 'React Developer', source: 'Indeed' }],
  ['Naukri', {
    from: 'Naukri <info@naukri.com>', subject: 'You have successfully applied for Node.js Developer at Litware Pvt. Ltd.', text: 'Your application has been submitted.',
  }, { status: 'applied', company: 'Litware', role: 'Node.js Developer', source: 'Naukri' }],
  ['Internshala', {
    from: 'Internshala <student@internshala.com>', subject: 'Application submitted',
    text: 'You have successfully applied for the Full Stack Development internship at Proseware.',
  }, { status: 'applied', company: 'Proseware', role: 'Full Stack Development' }],
  ['coding test from HackerRank', {
    from: 'HackerRank <support@hackerrankforwork.com>', subject: 'Invitation: Contoso Coding Test for Software Engineer',
    text: 'Hi Tanya,\nYou have been invited to take the coding challenge for the Software Engineer position at Contoso. Please complete the test within 3 days.',
  }, { status: 'assessment', company: 'Contoso', role: 'Software Engineer' }],
  ['interview from a recruiter', {
    from: 'Asha Rao <asha.rao@northwindlabs.com>', subject: 'Interview for Backend Developer at Northwind Labs',
    text: 'Hi Tanya, we would like to schedule a technical interview with our team this Friday. Please share your availability.',
  }, { status: 'interview', company: 'Northwind Labs', role: 'Backend Developer' }],
  ['rejection under a neutral subject', {
    from: 'Fabrikam Careers <careers@fabrikam.com>', subject: 'Update on your application',
    text: 'Thank you for applying for the Full Stack Engineer role at Fabrikam. After careful review we have decided to move forward with other candidates.',
  }, { status: 'rejected', company: 'Fabrikam', role: 'Full Stack Engineer' }],
  ['offer', {
    from: 'HR <hr@proseware.co.in>', subject: 'Offer letter for Software Developer at Proseware',
    text: 'Dear Tanya, we are pleased to offer you the position of Software Developer.',
  }, { status: 'offer', company: 'Proseware', role: 'Software Developer' }],
  ['company taken from the sender domain', {
    from: 'Careers <careers@litware.in>', subject: 'We received your application',
    text: 'We have received your application for the Software Development Engineer role. Our team will review it.',
  }, { status: 'applied', company: 'Litware', role: 'Software Development Engineer' }],
];
for (const [name, email, expected] of cases) {
  test(`reads: ${name}`, () => {
    const got = parseEmail(email);
    assert.ok(got, 'should be recognised');
    for (const [k, v] of Object.entries(expected)) assert.equal(got[k], v, `${k}: ${JSON.stringify(got)}`);
  });
}

const ignored = [
  ['job alert', { from: 'LinkedIn Job Alerts <jobalerts-noreply@linkedin.com>', subject: '30+ new jobs for software engineer in Bengaluru', text: 'Contoso is hiring. You applied to similar roles.' }],
  ['invitation to apply', { from: 'Naukri <info@naukri.com>', subject: 'Contoso invites you to apply for SDE', text: 'Complete your application. Online test on Sunday.' }],
  ['loan application', { from: 'Bank <no-reply@bank.com>', subject: 'Your loan application has been received', text: 'Thank you for your application.' }],
  ['app permission notice', { from: 'Google <no-reply@accounts.google.com>', subject: 'Security alert', text: 'You allowed Claude for Gmail access to some of your Google Account data.' }],
  ['shopping', { from: 'Store <hello@store.com>', subject: 'Thank you for your interest in our winter sale', text: 'Shop now.' }],
  ['class test', { from: 'School <info@school.edu>', subject: 'Complete the test by Friday', text: 'Please complete the assessment for unit 3.' }],
  ['newsletter', { from: 'Dev Weekly <hi@devweekly.com>', subject: 'How to pass technical interviews', text: 'This week we look at graphs.' }],
];
for (const [name, email] of ignored) test(`ignores: ${name}`, () => assert.equal(parseEmail(email), null));

test('reads a resume sent directly to a recruiter', () => {
  const got = parseEmail({ sent: true, from: 'me@gmail.com', to: 'HR <hr@tailspin.io>', subject: 'Application for Software Engineer', text: '' });
  assert.deepEqual([got.company, got.role, got.source, got.confident], ['Tailspin', 'Software Engineer', 'Email', false]);
});
test('ignores an ordinary sent email', () => {
  assert.equal(parseEmail({ sent: true, to: 'a@b.com', subject: 'Lunch?', text: '' }), null);
});
