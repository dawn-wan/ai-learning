import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";

type ModelFile = { path: string; size: number; sha256: string };

/** 识别模型的文件清单。升级时要同时改大小和校验值。 */
export const MODELS = {
  detection: {
    path: "detection/ort/PP-OCRv6_medium_det.ort",
    size: 62160320,
    sha256: "b3fad30d6dde47fd015d92a10f6cddf5969d910c6460d2f9b82de59e97931738",
  },
  recognition: {
    path: "recognition/ort/PP-OCRv6_medium_rec.ort",
    size: 76691568,
    sha256: "14bf37252c87d2359764466c751d17787a28c9c5cbd5d64059a6f49b9dbd4ab4",
  },
  charactersDictionary: {
    path: "recognition/ppocrv6_dict.txt",
    size: 74948,
    sha256: "41557512862dfe31970cf22407742b629725461dd84c0d8771bde9c87c2202c8",
  },
  layout: {
    path: "layout/PP-DocLayoutV3.onnx",
    size: 129920689,
    sha256: "dc5670ebbb42e2ba4e41395fc55e8217b007134e8b9e35023d592a8fe040a288",
  },
  orientation: {
    path: "correction/PP-LCNet_x1_0_doc_ori.onnx",
    size: 6715311,
    sha256: "d85b3185075afca1a83157f73eac2e52b598d72e9d47dd19cc4a2f3605e23e3f",
  },
  textlineOrientation: {
    path: "correction/PP-LCNet_x0_25_textline_ori.onnx",
    size: 995895,
    sha256: "44dd0033f5215447fdce5f9333883c155806aebbb6bd00964d4a9b20e05d44b9",
  },
  formulaEncoder: {
    path: "formula/pix2text-mfr-int8_encoder.onnx",
    size: 23895824,
    sha256: "7a1a0b2152f4b2fc0ab86ca1de47224724e4198ba237f3d75650175427184d12",
  },
  formulaDecoder: {
    path: "formula/pix2text-mfr-int8_decoder.onnx",
    size: 9294554,
    sha256: "e13b85a47701d8a45754a92109eea0e064d167808f34b64e3ee4a58d672d106d",
  },
  formulaDecoderWithPast: {
    path: "formula/pix2text-mfr-int8_decoder_with_past.onnx",
    size: 8021211,
    sha256: "8c872acc11d0d8dbb7a07f1da49942456c5cdd5c2fda90fdea2b56c7a35af8e1",
  },
  formulaTokenizer: {
    path: "formula/pix2text-mfr_tokenizer.json",
    size: 39161,
    sha256: "3e2ab757277d22639bec28c9d7972e352d3d1dba223051fa674002dc5ab64df3",
  },
} satisfies Record<string, ModelFile>;

export const OCR_FILES: ModelFile[] = Object.values(MODELS);

export const modelPath = (f: ModelFile) => join(process.cwd(), "models", f.path);

/** 识别模型是否已经下载。没下载时不显示拍照入口。 */
export const ocrReady = () => OCR_FILES.every((f) => existsSync(modelPath(f)));

export async function sha256(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}
