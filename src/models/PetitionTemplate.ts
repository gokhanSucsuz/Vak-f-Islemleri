import mongoose, { Schema, Document } from "mongoose";
import { applyFieldEncryption } from "@/lib/encryption";

export interface IPetitionTemplate extends Document {
  type: "detayli" | "matbu" | "komur";
  fileName: string;
  fileSize: number;
  htmlContent: string;
  docxCompressed?: Buffer;
  uploadedBy?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const PetitionTemplateSchema = new Schema<IPetitionTemplate>(
  {
    type: {
      type: String,
      enum: ["detayli", "matbu", "komur"],
      required: true,
      unique: true,
    },
    fileName: { type: String, required: true },
    fileSize: { type: Number, default: 0 },
    htmlContent: { type: String, required: true },
    docxCompressed: { type: Buffer },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true }
);

applyFieldEncryption(PetitionTemplateSchema, {
  stringFields: ["htmlContent"],
  bufferFields: ["docxCompressed"],
});

if (mongoose.models.PetitionTemplate) {
  const existingTypePath = mongoose.models.PetitionTemplate.schema.path("type") as any;
  if (existingTypePath?.enumValues && !existingTypePath.enumValues.includes("komur")) {
    delete mongoose.models.PetitionTemplate;
  }
}

export default mongoose.models.PetitionTemplate ||
  mongoose.model<IPetitionTemplate>("PetitionTemplate", PetitionTemplateSchema);
