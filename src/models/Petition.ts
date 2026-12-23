import mongoose, { Schema, Document } from "mongoose";
import { applyFieldEncryption } from "@/lib/encryption";

export interface ICoalExtractedField {
  key: string;
  label: string;
  value: string;
}

export interface ICoalPetitionData {
  householdNo?: string;
  householdSize: number;
  totalHouseholdIncome: number;
  perCapitaIncome: number;
  isRenter: boolean;
  housingStatus?: string;
  rentAmount: number;
  hasDebt: boolean;
  debtAmount: number;
  debtDescription?: string;
  phone?: string;
  address?: string;
  neighborhood?: string;
  householdNotes?: string;
  extractedFields?: ICoalExtractedField[];
  extraValues?: Record<string, string>;
}

export interface IPetition extends Document {
  petitionType: "detayli" | "matbu" | "komur";
  citizenName: string;
  tcNo: string;
  subject?: string;
  coalHouseholdKey?: string | null;
  coalData?: ICoalPetitionData | null;
  contentCompressed: Buffer;
  originalSize: number;
  isArchived?: boolean;
  archivedAt?: Date | null;
  archivedBy?: mongoose.Types.ObjectId | null;
  archiveYear?: number | null;
  archiveLabel?: string;
  createdBy: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const PetitionSchema = new Schema<IPetition>(
  {
    petitionType: {
      type: String,
      enum: ["detayli", "matbu", "komur"],
      required: true,
      index: true,
    },
    citizenName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    tcNo: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    subject: {
      type: String,
      trim: true,
      default: "",
    },
    // Mükerrer hane başvurularını veritabanı seviyesinde atomik olarak engelleyen deterministik HMAC anahtarı
    coalHouseholdKey: {
      type: String,
    },
    // Kömür yardımı dilekçelerindeki tüm alanlar, gelir/kişi sayısı/kira/borç verileri
    coalData: {
      type: Schema.Types.Mixed,
      default: null,
    },
    // Gzip ile sıkıştırılmış HTML içerik (~1-2 KB/kayıt) - veritabanı şişmesini önler
    contentCompressed: {
      type: Buffer,
      required: true,
    },
    originalSize: {
      type: Number,
      default: 0,
    },
    isArchived: {
      type: Boolean,
      default: false,
      index: true,
    },
    archivedAt: {
      type: Date,
      default: null,
    },
    archivedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    archiveYear: {
      type: Number,
      default: null,
      index: true,
    },
    archiveLabel: {
      type: String,
      trim: true,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
    },
  },
  { timestamps: true }
);

PetitionSchema.index({ createdAt: -1 });
PetitionSchema.index({ petitionType: 1, createdAt: -1 });
PetitionSchema.index({ createdBy: 1, createdAt: -1 });
PetitionSchema.index({ petitionType: 1, isArchived: 1, archiveYear: -1, createdAt: -1 });
PetitionSchema.index(
  { coalHouseholdKey: 1 },
  {
    unique: true,
    partialFilterExpression: {
      petitionType: "komur",
      isArchived: { $ne: true },
      coalHouseholdKey: { $type: "string" },
    },
  }
);

applyFieldEncryption(PetitionSchema, {
  stringFields: ["citizenName", "tcNo", "subject"],
  jsonFields: ["coalData"],
  bufferFields: ["contentCompressed"],
});

if (mongoose.models.Petition) {
  const existingTypePath = mongoose.models.Petition.schema.path("petitionType") as any;
  const existingCoalDataPath = mongoose.models.Petition.schema.path("coalData");
  const existingHouseholdKeyPath = mongoose.models.Petition.schema.path("coalHouseholdKey");
  const existingArchivedPath = mongoose.models.Petition.schema.path("isArchived");
  if (
    (existingTypePath?.enumValues && !existingTypePath.enumValues.includes("komur")) ||
    !existingCoalDataPath ||
    !existingHouseholdKeyPath ||
    !existingArchivedPath
  ) {
    delete mongoose.models.Petition;
  }
}

export default mongoose.models.Petition ||
  mongoose.model<IPetition>("Petition", PetitionSchema);
