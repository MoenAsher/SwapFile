import type { FileKind } from '../lib/detect'
import type { PdfToolId, ToolId } from '../queue/types'

export interface ToolDef {
  path: string
  /** Short name for tiles, navigation and the PDF hub. */
  label: string
  heading: string
  description: string
  kinds: FileKind[]
  accept: string
  outputs: string[]
  /** Outputs marked "Slow" in the format picker. */
  slow?: string[]
  help?: string
}

/** The Video page's sixth format: the sound of each file, converted as on the Audio page. */
export const AUDIO_ONLY = 'Audio only'

const PDF = 'application/pdf,.pdf'
const IMAGES = 'image/*,.heic,.heif,.avif'
const pdfTool = (
  slug: string,
  label: string,
  description: string,
  extra: Partial<ToolDef> = {},
): ToolDef => ({
  path: `/pdf/${slug}`,
  label,
  heading: label,
  description,
  kinds: ['pdf'],
  accept: PDF,
  outputs: [],
  ...extra,
})

export const TOOLS: Record<ToolId, ToolDef> = {
  video: {
    path: '/video',
    label: 'Videos',
    heading: 'Video converter',
    description: 'Camera clips to MP4, MOV and more',
    kinds: ['video'],
    accept: '.mts,.m2ts,.mkv,.avi,video/*',
    outputs: ['MP4', 'MOV', 'MKV', 'WEBM', 'GIF', AUDIO_ONLY],
    slow: ['WEBM'],
    help: 'Camera files are in PRIVATE/AVCHD/BDMV/STREAM on the SD card. Use a USB-C card reader.',
  },
  pictures: {
    path: '/pictures',
    label: 'Pictures',
    heading: 'Picture converter',
    description: 'iPhone photos to JPG, PNG and more',
    kinds: ['image'],
    accept: IMAGES,
    outputs: ['JPG', 'PNG', 'WebP', 'AVIF'],
    slow: ['AVIF'],
  },
  pdf: {
    path: '/pdf',
    label: 'PDFs',
    heading: 'PDF tools',
    description: 'Merge, split, compress and more',
    kinds: ['pdf'],
    accept: PDF,
    outputs: [],
  },
  audio: {
    path: '/audio',
    label: 'Audio',
    heading: 'Audio converter',
    description: 'Change format, or take the sound from a video',
    kinds: ['audio', 'video'],
    accept: 'audio/*,video/*,.mts,.m2ts,.flac,.opus,.ac3,.amr,.wma',
    outputs: ['MP3', 'M4A', 'WAV', 'FLAC', 'OGG'],
  },
  'pdf/merge': pdfTool('merge', 'Merge PDFs', 'Join several PDFs into one'),
  'pdf/split': pdfTool('split', 'Split PDF', 'Take out pages, or cut a PDF into parts'),
  'pdf/organize': pdfTool('organize', 'Organize pages', 'Reorder, rotate or delete pages'),
  'pdf/from-images': pdfTool('from-images', 'Images to PDF', 'Put pictures into one PDF', {
    kinds: ['image'],
    accept: IMAGES,
  }),
  'pdf/to-images': pdfTool('to-images', 'PDF to images', 'Save each page as a picture', {
    outputs: ['JPG', 'PNG'],
  }),
  'pdf/compress': pdfTool('compress', 'Compress PDF', 'Make a PDF smaller'),
  'pdf/number': pdfTool('number', 'Add page numbers', 'Print a number on every page'),
  'pdf/watermark': pdfTool('watermark', 'Add a watermark', 'Print text across the pages'),
}

export const MAIN_TOOLS = ['video', 'pictures', 'pdf', 'audio'] as const satisfies ToolId[]
export const PDF_TOOLS = (Object.keys(TOOLS) as ToolId[]).filter((id): id is PdfToolId =>
  id.startsWith('pdf/'),
)

export const TOOL_FOR_KIND: Record<FileKind, (typeof MAIN_TOOLS)[number]> = {
  video: 'video',
  image: 'pictures',
  pdf: 'pdf',
  audio: 'audio',
}
