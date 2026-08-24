import { act, render } from '@testing-library/react';
import { createElement } from 'react';
import { PdfPreview } from './pdf-preview';

let registerScroll: ((scrollTo: jest.Mock) => void) | undefined;

jest.mock('react-pdf-highlighter', () => ({
  AreaHighlight: () => null,
  Highlight: () => null,
  PdfHighlighter: (props: { scrollRef: (scrollTo: jest.Mock) => void }) => {
    registerScroll = props.scrollRef;
    return null;
  },
  PdfLoader: (props: { children: (document: unknown) => unknown }) =>
    props.children({
      numPages: 3,
      getPage: () =>
        Promise.resolve({
          getViewport: () => ({ width: 100, height: 200 }),
        }),
    }),
  Popup: () => null,
}));

jest.mock('./hooks', () => ({
  useCatchDocumentError: () => '',
}));

jest.mock('@/utils/authorization-util', () => ({
  getAuthorization: () => 'token',
}));

jest.mock('@/components/ui/spin', () => ({
  Spin: () => null,
}));

jest.mock('@/pages/document-viewer/file-error', () => () => null);

describe('PdfPreview', () => {
  beforeEach(() => {
    registerScroll = undefined;
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  const highlight = (pageNumber = 2) =>
    ({
      id: 'chunk-1',
      comment: { text: '', emoji: '' },
      content: { text: 'selected chunk' },
      position: {
        boundingRect: { x1: 1, x2: 2, y1: 3, y2: 4, width: 100, height: 200 },
        rects: [],
        pageNumber,
      },
    }) as never;

  it('applies an initial deep-link highlight when PDF scrolling becomes ready', () => {
    const selectedHighlight = highlight();
    const scrollTo = jest.fn();

    render(
      createElement(PdfPreview, {
        highlights: [selectedHighlight],
        url: '/api/v1/documents/document-1/preview',
      }),
    );

    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(scrollTo).not.toHaveBeenCalled();

    act(() => {
      registerScroll?.(scrollTo);
    });
    expect(scrollTo).not.toHaveBeenCalled();

    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(scrollTo).toHaveBeenCalledWith(selectedHighlight);
  });

  it('ignores a highlight whose page is outside the PDF', () => {
    const scrollTo = jest.fn();

    render(
      createElement(PdfPreview, {
        highlights: [highlight(4)],
        url: '/api/v1/documents/document-1/preview',
      }),
    );

    act(() => {
      registerScroll?.(scrollTo);
      jest.advanceTimersByTime(100);
    });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('cancels a pending scroll when the PDF changes', () => {
    const selectedHighlight = highlight();
    const firstScrollTo = jest.fn();
    const secondScrollTo = jest.fn();
    const { rerender } = render(
      createElement(PdfPreview, {
        highlights: [selectedHighlight],
        url: '/api/v1/documents/document-1/preview',
      }),
    );

    act(() => {
      registerScroll?.(firstScrollTo);
    });
    rerender(
      createElement(PdfPreview, {
        highlights: [selectedHighlight],
        url: '/api/v1/documents/document-2/preview',
      }),
    );
    act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(firstScrollTo).not.toHaveBeenCalled();

    act(() => {
      registerScroll?.(secondScrollTo);
      jest.advanceTimersByTime(100);
    });
    expect(secondScrollTo).toHaveBeenCalledWith(selectedHighlight);
  });
});
