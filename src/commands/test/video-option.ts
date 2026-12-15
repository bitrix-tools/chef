import { VIDEO_MODES, isVideoMode } from '../../modules/engines/test/e2e/playwright/video-config';

/**
 * Why the `--video` of a run is rejected, or null when it is fine. Checked by chef, not by
 * Commander, so that with --reporter json a rejected value is still reported as JSON.
 */
export function findVideoOptionError(video: unknown, type?: 'unit' | 'e2e'): string | null
{
	if (video === undefined)
	{
		return null;
	}

	if (type === 'unit')
	{
		return '--video applies to e2e tests only (chef test e2e).';
	}

	if (!isVideoMode(video))
	{
		return `Unknown --video mode "${video}". Use one of: ${VIDEO_MODES.join(', ')}. `
			+ 'A bare --video takes the next argument as the mode: put it after the extensions or write --video=<mode>.';
	}

	return null;
}
