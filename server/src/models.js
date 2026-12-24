import mongoose from 'mongoose';
import { STATUSES } from '../../shared/statuses.js';

const { Schema, model } = mongoose;
const owner = { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true };

export const User = model('User', new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, default: '' },
  passwordHash: { type: String, required: true },
  google: {
    email: String,
    refreshToken: String, // encrypted
    connectedAt: Date,
    needsReconnect: { type: Boolean, default: false },
  },
  emailSync: { lastAt: Date, error: String },
  sheet: { id: String, tabId: Number, url: String, lastAt: Date, error: String },
  syncLockUntil: Date,
}, { timestamps: true }));

export const Resume = model('Resume', new Schema({
  user: owner,
  name: { type: String, required: true },
  text: { type: String, required: true },
  isDefault: { type: Boolean, default: false },
}, { timestamps: true }));

const eventSchema = new Schema({
  status: { type: String, enum: STATUSES },
  at: { type: Date, required: true },
  via: { type: String, enum: ['email', 'manual', 'sheet'], required: true },
  subject: String,
  from: String,
  threadId: String,
}, { _id: false });

const applicationSchema = new Schema({
  user: owner,
  company: { type: String, required: true, trim: true },
  companyKey: { type: String, index: true },
  role: { type: String, default: '', trim: true },
  status: { type: String, enum: STATUSES, default: 'applied' },
  appliedAt: { type: Date, default: Date.now },
  location: { type: String, default: '' },
  source: { type: String, default: '' },
  jobUrl: { type: String, default: '' },
  notes: { type: String, default: '' },
  needsReview: { type: Boolean, default: false },
  events: [eventSchema],
  analysis: { type: Schema.Types.ObjectId, ref: 'Analysis' },
  score: Number,
  // What this row looked like in the sheet after the last sync. A cell that differs was edited there.
  sheetRow: { type: [String], default: undefined },
}, { timestamps: true });
applicationSchema.pre('validate', function setKey() {
  this.companyKey = companyKey(this.company);
});
export const Application = model('Application', applicationSchema);

/** One record per email already handled, so no email is ever counted twice. */
const emailSchema = new Schema({
  user: owner,
  gmailId: { type: String, required: true },
  outcome: { type: String, enum: ['created', 'updated', 'ignored'] },
  application: { type: Schema.Types.ObjectId, ref: 'Application' },
}, { timestamps: true });
emailSchema.index({ user: 1, gmailId: 1 }, { unique: true });
export const EmailRecord = model('EmailRecord', emailSchema);

export const Analysis = model('Analysis', new Schema({
  user: owner,
  resume: { type: Schema.Types.ObjectId, ref: 'Resume' },
  resumeName: String,
  company: String,
  role: String,
  jobDescription: { type: String, required: true },
  engine: { type: String, enum: ['ai', 'keywords'] },
  notice: String,
  summary: String,
  requirements: [new Schema({
    text: String,
    importance: { type: String, enum: ['must', 'nice'] },
    status: { type: String, enum: ['met', 'partial', 'missing'] },
    evidence: String,
  }, { _id: false })],
  changes: [new Schema({
    section: String,
    before: String,
    after: String,
    why: String,
    requirements: [Number],
  }, { _id: false })],
  score: Number,
  potentialScore: Number,
}, { timestamps: true }));

/** "Acme Technologies Pvt. Ltd." and "Acme Technologies" are the same company. */
export function companyKey(name = '') {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\b(private|pvt|limited|ltd|inc|llc|llp|corp|corporation|co|gmbh|plc|india|com)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || name.toLowerCase().trim();
}
