import mongoose from 'mongoose';
import { applyFieldEncryption } from '@/lib/encryption';
import { SUPERADMIN_DISPLAY_NAME, SUPERADMIN_DEFAULT_TITLE } from '@/lib/staffIdentity';

const UserSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
    },
    password: {
      type: String,
      required: true,
    },
    passwordVisible: {
      type: String,
      default: '',
    },
    role: {
      type: String,
      enum: ['superadmin', 'manager', 'personnel'],
      default: 'personnel',
    },
    title: {
      type: String,
      default: '',
    },
    canManageApplications: {
      type: Boolean,
      default: false,
    },
    authorizedModules: {
      type: [String],
      default: [],
    },
  },
  { timestamps: true }
);

applyFieldEncryption(UserSchema, {
  stringFields: ['name', 'passwordVisible'],
});

function normalizeUserIdentityDoc(doc: any) {
  if (!doc || typeof doc !== 'object') return;
  const rawName = typeof doc.name === 'string' ? doc.name.trim() : '';
  const rawRole = typeof doc.role === 'string' ? doc.role.trim().toLowerCase() : '';
  const rawEmail = typeof doc.email === 'string' ? doc.email.trim().toLowerCase() : '';
  const isSuperAdminDoc =
    rawRole === 'superadmin' ||
    rawEmail === 'gokhansucsuz@gmail.com' ||
    /^(s[üu]per\s*adm[iİı]n|superadmin)$/i.test(rawName);

  if (isSuperAdminDoc) {
    if (!rawName || /^(s[üu]per\s*adm[iİı]n|superadmin)$/i.test(rawName)) {
      doc.name = SUPERADMIN_DISPLAY_NAME;
    }
    const rawTitle = typeof doc.title === 'string' ? doc.title.trim() : '';
    if (!rawTitle || /^(s[üu]per\s*adm[iİı]n|superadmin|personel)$/i.test(rawTitle)) {
      doc.title = SUPERADMIN_DEFAULT_TITLE;
    }
  }
}

UserSchema.post('init', function (doc: any) {
  normalizeUserIdentityDoc(doc);
});

UserSchema.post('find', function (docs: any[]) {
  if (Array.isArray(docs)) {
    for (const d of docs) normalizeUserIdentityDoc(d);
  }
});

UserSchema.post('findOne', function (doc: any) {
  normalizeUserIdentityDoc(doc);
});

UserSchema.post('findOneAndUpdate', function (doc: any) {
  normalizeUserIdentityDoc(doc);
});

export default mongoose.models.User || mongoose.model('User', UserSchema);
