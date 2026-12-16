// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_UPLOAD_BYTES } from "@/lib/domain/upload-validation";
import { uploadPathnameSchema } from "@/lib/validation/upload";
import { PhotoUploader } from "./photo-uploader";

// The browser upload goes straight to Blob; here it's a stub.
const upload = vi.hoisted(() => vi.fn());
vi.mock("@vercel/blob/client", () => ({ upload }));

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

// jsdom can't decode images.
const readImageSize = vi.hoisted(() => vi.fn());
vi.mock("./read-image-size", () => ({ readImageSize }));

const PHOTO_ID = "6f1c2f8e-6c1b-4d55-9a57-3f1a3c2b9d10";

function file(name: string, type: string, size = 1024) {
  const f = new File([new Uint8Array(Math.min(size, 16))], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  upload.mockReset();
  push.mockReset();
  readImageSize.mockReset();
  readImageSize.mockResolvedValue({ width: 1200, height: 800 });
  upload.mockImplementation(async (pathname: string) => ({
    pathname,
    url: `https://x.private.blob.vercel-storage.com/${pathname}`,
  }));
  fetchMock = vi.fn(async () =>
    Response.json({ photo: { id: PHOTO_ID } }, { status: 201 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  URL.createObjectURL = vi.fn(() => "blob:preview-1");
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const picker = () => screen.getByLabelText(/choose a photo/i);

async function choose(f: File) {
  const user = userEvent.setup({ applyAccept: false });
  await user.upload(picker(), f);
}

describe("PhotoUploader", () => {
  it("offers a labelled picker for JPEG, PNG, and WebP that doesn't force the camera", () => {
    render(<PhotoUploader />);

    const input = picker();
    expect(input).toHaveAttribute("type", "file");
    expect(input).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
    // `capture` would make phones open only the camera; without it the
    // picker offers both the camera and the photo library.
    expect(input).not.toHaveAttribute("capture");
    expect(input).not.toHaveAttribute("multiple");
  });

  it.each([
    [
      "a GIF",
      file("party.gif", "image/gif"),
      "This file type isn't supported. Choose a JPEG, PNG, or WebP photo.",
    ],
    [
      "an empty file",
      file("empty.jpg", "image/jpeg", 0),
      "This file is empty. Choose another photo.",
    ],
    [
      "a file over 10 MB",
      file("huge.jpg", "image/jpeg", MAX_UPLOAD_BYTES + 1),
      "This photo is over the 10 MB limit. Choose a smaller photo.",
    ],
  ])(
    "explains why %s can't be uploaded and never uploads it",
    async (_label, f, message) => {
      render(<PhotoUploader />);

      await choose(f);

      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(upload).not.toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("accepts a file of exactly 10 MB", async () => {
    render(<PhotoUploader />);

    await choose(file("big.jpg", "image/jpeg", MAX_UPLOAD_BYTES));

    await waitFor(() => expect(upload).toHaveBeenCalled());
  });

  it("previews the photo, uploads it straight to Blob, saves it, and opens it", async () => {
    render(<PhotoUploader />);
    const photo = file("Grandma 1952.png", "image/png");

    await choose(photo);

    expect(await screen.findByAltText(/your photo/i)).toHaveAttribute(
      "src",
      "blob:preview-1",
    );
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/photos/${PHOTO_ID}`),
    );

    const [pathname, body, options] = upload.mock.calls[0];
    expect(uploadPathnameSchema.safeParse(pathname).success).toBe(true);
    expect(pathname).toMatch(/\.png$/);
    expect(body).toBe(photo);
    expect(options).toMatchObject({
      access: "private",
      handleUploadUrl: "/api/uploads",
      contentType: "image/png",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/photos");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      pathname,
      fileName: "Grandma 1952.png",
      width: 1200,
      height: 800,
    });
  });

  it("uploads a photo dropped onto the drop zone", async () => {
    render(<PhotoUploader />);

    fireEvent.drop(screen.getByTestId("drop-zone"), {
      dataTransfer: { files: [file("dropped.jpg", "image/jpeg")] },
    });

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/photos/${PHOTO_ID}`),
    );
  });

  it("asks for one photo at a time when several are dropped", async () => {
    render(<PhotoUploader />);

    fireEvent.drop(screen.getByTestId("drop-zone"), {
      dataTransfer: {
        files: [file("a.jpg", "image/jpeg"), file("b.jpg", "image/jpeg")],
      },
    });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /one photo at a time/i,
    );
    expect(upload).not.toHaveBeenCalled();
  });

  it("refuses a file the browser can't read as an image", async () => {
    readImageSize.mockRejectedValueOnce(new Error("decode failed"));
    render(<PhotoUploader />);

    await choose(file("broken.jpg", "image/jpeg"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /couldn't read this photo/i,
    );
    expect(upload).not.toHaveBeenCalled();
  });

  it("lets the visitor retry a failed upload without choosing the file again", async () => {
    upload.mockRejectedValueOnce(new Error("network down"));
    const user = userEvent.setup({ applyAccept: false });
    render(<PhotoUploader />);
    const photo = file("retry.jpg", "image/jpeg");

    await user.upload(picker(), photo);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /upload didn't finish/i,
    );
    await user.click(screen.getByRole("button", { name: /try again/i }));

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/photos/${PHOTO_ID}`),
    );
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1][1]).toBe(photo);
    // A fresh pathname each attempt, so a half-finished blob is never reused.
    expect(upload.mock.calls[1][0]).not.toBe(upload.mock.calls[0][0]);
  });

  it("replaces the drop zone with the preview, file details, and actions", async () => {
    // Held in progress, so the uploading state can be inspected.
    upload.mockImplementation(() => new Promise(() => undefined));
    render(<PhotoUploader />);

    await choose(file("Grandma 1952.png", "image/png", 1536 * 1024));

    expect(await screen.findByAltText(/your photo/i)).toBeInTheDocument();
    expect(screen.queryByTestId("drop-zone")).not.toBeInTheDocument();
    expect(screen.getByText("Grandma 1952.png")).toBeInTheDocument();
    expect(screen.getByText(/1\.5 MB/)).toBeInTheDocument();
    expect(screen.getByLabelText(/replace photo/i)).toHaveAttribute(
      "type",
      "file",
    );
    expect(
      screen.getByRole("button", { name: /cancel upload/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: /upload progress/i }),
    ).toHaveAttribute("aria-valuenow", "0");
    // Nothing to submit twice while the upload runs.
    expect(
      screen.queryByRole("button", { name: /try again/i }),
    ).not.toBeInTheDocument();
  });

  it("cancels an upload in progress without an error and restores the drop zone", async () => {
    let signal: AbortSignal | undefined;
    // Like the real client: rejects once its abort signal fires.
    upload.mockImplementationOnce(
      (
        _pathname: string,
        _body: File,
        options: { abortSignal?: AbortSignal },
      ) =>
        new Promise((_resolve, reject) => {
          signal = options.abortSignal;
          signal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const user = userEvent.setup({ applyAccept: false });
    render(<PhotoUploader />);
    const photo = file("cancel me.jpg", "image/jpeg");

    await user.upload(picker(), photo);
    await user.click(
      await screen.findByRole("button", { name: /cancel upload/i }),
    );

    expect(signal?.aborted).toBe(true);
    expect(await screen.findByTestId("drop-zone")).toBeInTheDocument();
    expect(screen.queryByAltText(/your photo/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText(/empty/i)).not.toBeInTheDocument();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview-1");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();

    // The same photo can be chosen again straight away.
    await user.upload(picker(), photo);
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/photos/${PHOTO_ID}`),
    );
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1][1]).toBe(photo);
  });

  it("ignores an upload that finishes after it was canceled", async () => {
    let finish: () => void = () => undefined;
    // Ignores its abort signal, like a request that was already done.
    upload.mockImplementationOnce(
      (pathname: string) =>
        new Promise((resolve) => {
          finish = () => resolve({ pathname, url: "https://x/y" });
        }),
    );
    const user = userEvent.setup({ applyAccept: false });
    render(<PhotoUploader />);

    await user.upload(picker(), file("late.jpg", "image/jpeg"));
    await user.click(
      await screen.findByRole("button", { name: /cancel upload/i }),
    );
    finish();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("drop-zone")).toBeInTheDocument();
    expect(screen.queryByAltText(/your photo/i)).not.toBeInTheDocument();
  });

  it("drops a save that answers after the upload was canceled", async () => {
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    );
    const user = userEvent.setup({ applyAccept: false });
    render(<PhotoUploader />);

    await user.upload(picker(), file("slow save.jpg", "image/jpeg"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const [, init] = fetchMock.mock.calls[0];
    await user.click(screen.getByRole("button", { name: /cancel upload/i }));
    expect(init.signal.aborted).toBe(true);
    answer(Response.json({ photo: { id: PHOTO_ID } }, { status: 201 }));

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByTestId("drop-zone")).toBeInTheDocument();
  });

  it("replacing the photo mid-upload cancels the first upload", async () => {
    let firstSignal: AbortSignal | undefined;
    upload.mockImplementationOnce(
      (
        _pathname: string,
        _body: File,
        options: { abortSignal?: AbortSignal },
      ) =>
        new Promise((_resolve, reject) => {
          firstSignal = options.abortSignal;
          firstSignal?.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError")),
          );
        }),
    );
    const user = userEvent.setup({ applyAccept: false });
    render(<PhotoUploader />);
    const second = file("second.jpg", "image/jpeg");

    await user.upload(picker(), file("first.jpg", "image/jpeg"));
    await user.upload(await screen.findByLabelText(/replace photo/i), second);

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/photos/${PHOTO_ID}`),
    );
    expect(firstSignal?.aborted).toBe(true);
    expect(upload).toHaveBeenCalledTimes(2);
    expect(upload.mock.calls[1][1]).toBe(second);
    expect(push).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the photo after a failed upload and can remove it", async () => {
    upload.mockRejectedValueOnce(new Error("network down"));
    const user = userEvent.setup({ applyAccept: false });
    render(<PhotoUploader />);

    await user.upload(picker(), file("kept.jpg", "image/jpeg"));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      /upload didn't finish/i,
    );
    expect(screen.getByAltText(/your photo/i)).toBeInTheDocument();
    expect(screen.getByText("kept.jpg")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /remove photo/i }));

    expect(screen.getByTestId("drop-zone")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByAltText(/your photo/i)).not.toBeInTheDocument();
  });

  it("clears an old error when a new photo is chosen", async () => {
    upload.mockImplementation(() => new Promise(() => undefined));
    const user = userEvent.setup({ applyAccept: false });
    render(<PhotoUploader />);

    await user.upload(picker(), file("party.gif", "image/gif"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.upload(picker(), file("good.jpg", "image/jpeg"));

    expect(await screen.findByAltText(/your photo/i)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the server's message when saving the photo fails", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: "unsupported_type",
            message:
              "This file type isn't supported. Choose a JPEG, PNG, or WebP photo.",
          },
        },
        { status: 400 },
      ),
    );
    render(<PhotoUploader />);

    await choose(file("odd.jpg", "image/jpeg"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This file type isn't supported. Choose a JPEG, PNG, or WebP photo.",
    );
    expect(push).not.toHaveBeenCalled();
  });
});
