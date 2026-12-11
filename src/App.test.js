import { fireEvent, render, screen } from '@testing-library/react';
import App from './App';

jest.mock('react-markdown', () => ({ children }) => <div>{children}</div>);
jest.mock('./routes/TerrainGeneratorTest', () => () => null);

beforeEach(() => {
  window.scrollTo = jest.fn();
});

test('renders the local ROM entry point and refreshed application shell', async () => {
  render(<App />);
  expect(await screen.findByLabelText('Choose a ROM file')).toHaveAttribute('accept', '.nes');
  expect(screen.getByRole('heading', { name: /zelda ii randomizer/i })).toBeInTheDocument();
  expect(screen.getByText(/your rom is never uploaded/i)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /zelda ii/i })).toHaveAttribute('href', '/');
});

test('canceling ROM selection leaves the upload screen usable', async () => {
  render(<App />);
  fireEvent.change(await screen.findByLabelText('Choose a ROM file'), { target: { files: [] } });
  expect(screen.getByRole('heading', { name: /load a rom/i })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('reports invalid ROM files instead of replacing application state', async () => {
  const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Choose a ROM file'), {
      target: { files: [new File(['invalid'], 'invalid.nes')] }
    });
    expect(await screen.findByText(/ROM verification requires Web Crypto|Unsupported ROM revision/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /load a rom/i })).toBeInTheDocument();
    expect(errorLog).toHaveBeenCalled();
  } finally {
    errorLog.mockRestore();
  }
});
