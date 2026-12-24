/** Fills one account with made-up data, for screenshots and demos: npm run seed -w server */
import bcrypt from 'bcryptjs';
import { connectDb, disconnectDb } from './db.js';
import { analyse } from './matcher.js';
import { Analysis, Application, EmailRecord, Resume, User } from './models.js';

const EMAIL = 'demo@example.com';
const PASSWORD = 'demo-password';
const ago = (days) => new Date(Date.now() - days * 86_400_000);
const e = (status, days, subject) => ({ status, at: ago(days), via: subject ? 'email' : 'manual', subject });

await connectDb();
const old = await User.findOne({ email: EMAIL });
if (old) {
  await Promise.all([Application, Resume, Analysis, EmailRecord].map((m) => m.deleteMany({ user: old._id })));
  await old.deleteOne();
}
const user = await User.create({ email: EMAIL, name: 'Demo', passwordHash: await bcrypt.hash(PASSWORD, 12) });
const resume = await Resume.create({
  user: user._id, name: 'Full stack resume', isDefault: true,
  text: `Sam Demo\nSummary\nFull stack developer who builds web apps with React and Node.js.\nSkills\nJavaScript, TypeScript, React, Node.js, Express, MongoDB, Python, Git, SQL\nExperience\nSoftware Intern, Fabrikam\nBuilt REST APIs in Node.js and Express and connected them to a React dashboard.\nDesigned MongoDB schemas for orders and invoices.\nProjects\nRoute planner: a Python service that finds the shortest delivery route.`,
});
const jobDescription = `Company: Northwind Labs\nRole: Backend Developer\nRequirements:\n- Strong JavaScript and TypeScript\n- Node.js, Express and REST APIs\n- MongoDB or another NoSQL database\n- Docker and CI/CD\nNice to have:\n- Redis, GraphQL, AWS`;
const analysis = await Analysis.create({ user: user._id, resume: resume._id, resumeName: resume.name, jobDescription, ...(await analyse(resume.text, jobDescription)) });

const rows = [
  ['Northwind Labs', 'Backend Developer', 'Bengaluru', 'LinkedIn', [e('applied', 16, 'Your application was sent to Northwind Labs'), e('assessment', 11, 'Coding test for Backend Developer'), e('interview', 3, 'Interview for Backend Developer at Northwind Labs')], { analysis: analysis._id, score: analysis.score }],
  ['Contoso', 'Software Engineer', 'Pune', 'Naukri', [e('applied', 9, 'Application submitted')], { score: 74 }],
  ['Tailspin', 'React Developer', 'Gurgaon', 'Indeed', [e('applied', 20, 'Indeed Application: React Developer'), e('rejected', 6, 'Update on your application')], {}],
  ['Proseware', 'Full Stack Engineer', 'Remote', 'Company site', [e('applied', 30, 'Thank you for applying to Proseware'), e('interview', 18, 'Interview with Proseware'), e('offer', 2, 'Offer letter')], { score: 88 }],
  ['Litware', 'Associate Software Engineer', 'Hyderabad', 'Company site', [e('applied', 4, 'We received your application'), e('assessment', 1, 'Online assessment invitation')], { needsReview: true }],
  ['Woodgrove', 'Node.js Developer', 'Bengaluru', 'Instahyre', [e('applied', 24, 'Application submitted')], {}],
  ['Fabrikam', 'SDE 1', 'Bengaluru', 'LinkedIn', [e('saved', 1)], { score: 61 }],
];
for (const [company, role, location, source, events, extra] of rows) {
  await Application.create({ user: user._id, company, role, location, source, events, status: events.at(-1).status, appliedAt: events[0].at, ...extra });
}
console.log(`Demo account ready: ${EMAIL} / ${PASSWORD}`);
await disconnectDb();
