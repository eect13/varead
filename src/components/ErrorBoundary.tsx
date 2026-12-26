import React from 'react';
import { AlertTriangle, RotateCcw, X } from 'lucide-react';

interface ErrorBoundaryProps {
  scope: 'app' | 'pane';
  title?: string;
  onRecover?: () => void;
  onClosePane?: () => void;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  private handleReloadView = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onRecover?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isApp = this.props.scope === 'app';
    return (
      <div
        className={`error-boundary-card ${isApp ? 'is-app' : 'is-pane'}`}
        role="alert"
        data-varead-error-boundary={this.props.scope}
      >
        <div className="error-boundary-inner">
          <div className="error-boundary-icon" aria-hidden="true">
            <AlertTriangle size={22} />
          </div>
          <h2 className="error-boundary-title">
            {this.props.title || (isApp ? 'Varead ran into a problem' : 'This reading pane crashed')}
          </h2>
          <p className="error-boundary-msg">{this.state.message}</p>
          <div className="error-boundary-actions">
            <button
              type="button"
              className="tool-btn primary"
              onClick={isApp ? () => window.location.reload() : this.handleReloadView}
            >
              <RotateCcw size={13} />
              {isApp ? 'Reload App' : 'Reload View'}
            </button>
            {!isApp && this.props.onClosePane && (
              <button
                type="button"
                className="tool-btn"
                onClick={() => {
                  this.setState({ hasError: false, message: '' });
                  this.props.onClosePane?.();
                }}
              >
                <X size={13} />
                Close Tab
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
