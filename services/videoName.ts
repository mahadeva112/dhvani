const VIDEO_EXT = /\.(mp4|mov|mkv|m4v|mxf|avi|webm|mts|m2ts|mpe?g|ts|wmv|3gp|flv|ogv)$/i;

/** Whether a file is a video, by its type or else its name: a system may know no type for a camera's own kinds (MXF). */
export const isVideoFile = (file: { type?: string; name?: string } | null | undefined): boolean =>
  Boolean(file && (/^video\//i.test(file.type || '') || (!/^audio\//i.test(file.type || '') && VIDEO_EXT.test(file.name || ''))));
