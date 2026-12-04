export async function uploadPasteImage(image: File, signal: AbortSignal): Promise<string> {
  const response = await fetch('/api/paste-image', {
    method: 'POST',
    headers: { 'Content-Type': 'image/png' },
    body: image,
    signal,
  });
  if (response.status === 413) throw new Error('The screenshot exceeds the 10 MiB upload limit.');
  if (response.status === 422) throw new Error('Use a valid PNG screenshot up to 40 megapixels.');
  if (response.status === 429) throw new Error('The server’s screenshot storage is full.');
  if (response.status === 501) throw new Error('Image paste requires a local tmux server.');
  if (!response.ok) throw new Error('Could not upload the screenshot.');

  const result: unknown = await response.json();
  if (
    typeof result !== 'object' ||
    result === null ||
    !('path' in result) ||
    typeof result.path !== 'string' ||
    !result.path
  ) {
    throw new Error('The server did not return a screenshot path.');
  }
  return result.path;
}
