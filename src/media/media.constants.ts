/** RabbitMQ publisher token used to emit media job events. */
export const MEDIA_PUBLISHER = 'MEDIA_PUBLISHER';

/** RabbitMQ queue shared by the HTTP publisher and the transcode worker. */
export const MEDIA_TRANSCODE_QUEUE = 'media.transcode';

/** Event emitted when a video upload is confirmed and ready to transcode. */
export const MEDIA_VIDEO_UPLOADED_EVENT = 'media.video.uploaded';
